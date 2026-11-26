"""RAG engine (LM Studio / any OpenAI-compatible server).

Async ingestion -> hybrid retrieval (dense + BM25 in Qdrant) -> cited, streamed answers.
"""
import asyncio
import json
import os
import re
import threading
import time
import uuid
from pathlib import Path
from typing import Any

import httpx
import qdrant_client
from fastapi import BackgroundTasks, FastAPI, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from llama_index.core import Settings, SimpleDirectoryReader, StorageContext, VectorStoreIndex
from llama_index.core.llms import ChatMessage
from llama_index.core.node_parser import SentenceSplitter
from llama_index.core.vector_stores import MetadataFilter, MetadataFilters
from llama_index.embeddings.openai_like import OpenAILikeEmbedding
from llama_index.llms.openai_like import OpenAILike
from llama_index.vector_stores.qdrant import QdrantVectorStore
from pydantic import BaseModel
from qdrant_client.http import models as qmodels

from pdf_media import (
    delete_pdf_media,
    extract_pdf_media,
    get_best_image_for_text,
    get_page_entry,
    get_page_image_url,
)

# ---------------------------------------------------------------- config
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "http://host.docker.internal:1234/v1")
LLM_API_KEY = os.getenv("LLM_API_KEY", "lm-studio")
LLM_MODEL = os.getenv("LLM_MODEL", "local-model")
EMBED_MODEL = os.getenv("EMBED_MODEL", "text-embedding-bge-m3")
QDRANT_URL = os.getenv("QDRANT_URL", "http://qdrant:6333")
COLLECTION = os.getenv("COLLECTION", "documents")

# Riittävä hakumäärä myös moniosaisille listoille ja yli 10 lähteelle
TOP_K = int(os.getenv("TOP_K", 12))
HYBRID_TOP_K = int(os.getenv("HYBRID_TOP_K", 12))
MIN_SPECIFIC_IMAGE_SCORE = float(os.getenv("MIN_SPECIFIC_IMAGE_SCORE", "0.50"))

TEMPERATURE = float(os.getenv("TEMPERATURE", 0.1))
STRIP_THINK = os.getenv("STRIP_THINK", "true").lower() == "true"
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", "/data/uploads"))
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MEDIA_DIR = Path(os.getenv("MEDIA_DIR", str(UPLOAD_DIR / "images")))
MEDIA_DIR.mkdir(parents=True, exist_ok=True)
MEDIA_URL_PREFIX = "/api/media"

EMBED_HINTS = (
    "embed",
    "bge-",
    "e5-",
    "nomic-embed",
    "gte-",
    "minilm",
    "snowflake-arctic-embed",
    "mxbai-embed",
)


def build_llm(model_name: str | None = None, temperature: float | None = None, timeout: int = 300) -> OpenAILike:
    return OpenAILike(
        model=(model_name or LLM_MODEL).strip() or LLM_MODEL,
        api_base=LLM_BASE_URL,
        api_key=LLM_API_KEY,
        is_chat_model=True,
        temperature=TEMPERATURE if temperature is None else temperature,
        timeout=timeout,
    )


Settings.llm = build_llm(LLM_MODEL, temperature=TEMPERATURE, timeout=300)
Settings.embed_model = OpenAILikeEmbedding(
    model_name=EMBED_MODEL,
    api_base=LLM_BASE_URL,
    api_key=LLM_API_KEY,
    embed_batch_size=16,
)
Settings.node_parser = SentenceSplitter(chunk_size=512, chunk_overlap=64)

# ---------------------------------------------------------------- vector store
client = qdrant_client.QdrantClient(url=QDRANT_URL)
aclient = qdrant_client.AsyncQdrantClient(url=QDRANT_URL)
store = QdrantVectorStore(
    client=client,
    aclient=aclient,
    collection_name=COLLECTION,
    enable_hybrid=True,
    fastembed_sparse_model="Qdrant/bm25",
)
storage_context = StorageContext.from_defaults(vector_store=store)
index = VectorStoreIndex.from_vector_store(store)

# ---------------------------------------------------------------- state
# Documents and conversations are persisted to a JSON file on the uploads volume, so the
# conversation history survives restarts. Search logs stay in memory.
STATE_PATH = Path(os.getenv("STATE_PATH", str(UPLOAD_DIR / "state.json")))
STATE_LOCK = threading.Lock()
DEFAULT_TITLE = "Uusi keskustelu"

DOCS: dict[str, dict] = {}  # every document belongs to exactly one conversation
CONVERSATIONS: dict[str, dict] = {}
SEARCH_LOG: list[dict] = []
MAX_LOG_ENTRIES = int(os.getenv("MAX_LOG_ENTRIES", 500))


def save_state() -> None:
    with STATE_LOCK:
        try:
            tmp = STATE_PATH.with_suffix(".tmp")
            tmp.write_text(
                json.dumps({"docs": DOCS, "conversations": CONVERSATIONS}, ensure_ascii=False),
                encoding="utf-8",
            )
            tmp.replace(STATE_PATH)
        except Exception as e:
            print(f"Failed to save state: {e}")


def load_state() -> None:
    if not STATE_PATH.exists():
        return
    try:
        data = json.loads(STATE_PATH.read_text(encoding="utf-8"))
    except Exception as e:
        print(f"Failed to load state: {e}")
        return
    DOCS.update(data.get("docs", {}))
    CONVERSATIONS.update(data.get("conversations", {}))
    for d in DOCS.values():  # background jobs do not survive a restart
        if d.get("status") in ("queued", "processing"):
            d.update(status="failed", error="Interrupted by a server restart. Upload the file again.")
        if d.get("suggestions_status") == "pending":
            d["suggestions_status"] = "failed"


load_state()


def conv_docs(cid: str) -> list[dict]:
    return [d for d in DOCS.values() if d.get("conversation_id") == cid]


def get_conv(cid: str) -> dict:
    conv = CONVERSATIONS.get(cid)
    if not conv:
        raise HTTPException(404, "Conversation not found")
    return conv


def conv_summary(conv: dict) -> dict:
    docs = conv_docs(conv["id"])
    return {
        "id": conv["id"],
        "title": conv["title"],
        "created_at": conv["created_at"],
        "updated_at": conv["updated_at"],
        "message_count": len(conv["messages"]),
        "doc_count": len(docs),
        "doc_names": [d["name"] for d in docs],
    }


def _is_meaningless_stem(stem: str) -> bool:
    s = (stem or "").strip()
    if not s or len(s) <= 3:
        return True

    # Jos nimessä on selviä sanoja ja erottimia (esim. "cv pekka-pouta uusi"), säilytetään se.
    if re.search(r"[ \-_]", s) and re.findall(r"[A-Za-zÀ-ÖØ-öø-ÿ]{3,}", s):
        return False

    has_alpha = bool(re.search(r"[A-Za-zÀ-ÖØ-öø-ÿ]", s))
    has_digit = bool(re.search(r"\d", s))
    vowels = len(re.findall(r"[aeiouyåäöAEIOUYÅÄÖ]", s))

    # Kirjaimia ja numeroita sekaisin ilman erottimia (esim. acf029q, jsafduifjndsautfg123)
    if has_alpha and has_digit and len(s) >= 6 and not re.search(r"[ \-_]", s):
        return True

    # Merkkijono ilman välilyöntejä, jossa vokaaleja on hyvin vähän tai ei lainkaan
    if " " not in s and len(s) >= 7 and vowels <= 1:
        return True

    # Pitkä yhtenäinen merkkijono ilman välilyöntejä/viivoja (esim. jsafduifjndsautfg)
    if len(s) >= 12 and not re.search(r"[ \-_]", s):
        return True

    return False


def make_title(question: str, doc_names: list[str] | None = None, max_len: int = 72) -> str:
    q = " ".join((question or "").split()).strip()
    stems = [
        re.sub(r"\s+", " ", Path(n).stem.replace("_", " ")).strip()
        for n in (doc_names or [])
        if isinstance(n, str) and n.strip()
    ]
    meaningful_names = list(
        dict.fromkeys(s for s in stems if not _is_meaningless_stem(s))
    )

    if not meaningful_names:
        if len(q) <= max_len:
            return q or DEFAULT_TITLE
        return q[: max_len - 3].rstrip() + "..."

    if len(meaningful_names) == 1:
        doc_part = meaningful_names[0]
    else:
        doc_part = f"{meaningful_names[0]} (+{len(meaningful_names) - 1})"

    sep = " — "
    if not q:
        full = doc_part
    else:
        full = f"{doc_part}{sep}{q}"

    if len(full) <= max_len:
        return full

    avail_for_q = max_len - len(doc_part) - len(sep)
    if avail_for_q >= 14:
        q_short = q[: avail_for_q - 3].rstrip() + "..."
        return f"{doc_part}{sep}{q_short}"

    doc_short = doc_part[: max(8, max_len - 3)].rstrip() + "..."
    return doc_short


app = FastAPI(title="Local RAG Engine")
app.mount(MEDIA_URL_PREFIX, StaticFiles(directory=str(MEDIA_DIR), html=False), name="media")

SYSTEM_PROMPT = (
    "You are a knowledgeable, helpful assistant answering in clear, natural Finnish. "
    "Use the numbered context below as your primary basis and cite document sources inline as [1], [2]. "
    "Do NOT give one-sentence answers when the user asks what something is, how it works, or for an explanation: "
    "expand thoroughly on relevant details, context, usage, and implications found in the sources.\n\n"
    "Knowledge & grounding rules:\n"
    "- Ground every claim from the provided documents in the numbered context and cite it as [1], [2].\n"
    "- If a topic is only mentioned briefly in the context and a broader explanation makes the answer genuinely helpful, "
    "you may add concise general background knowledge, but clearly distinguish general background knowledge from "
    "facts taken from the provided sources (do not attach [1] citations to outside knowledge).\n"
    "- If sources conflict, present both versions clearly and cite each.\n"
    "- If the provided context has no relevant information at all, state that clearly.\n\n"
    "Structure your response clearly using Markdown formatting:\n"
    "- Start with a clear overview, then use subheadings (e.g. ## Section Title) to cover distinct aspects.\n"
    "- When listing multiple items, examples, methods, or points, format each item with a concise **bold title** "
    "followed by a short explanation (e.g. **Item title** — explanation) so each item is easy to scan.\n"
    "- Use **bold** text for key terms and important points.\n"
    "- Use bullet points (- ) for lists where helpful.\n\n"
    "CONTEXT:\n{context}"
)


def _parse_json_string_array(raw: str, limit: int) -> list[str]:
    cleaned = re.sub(r"<think>.*?</think>", "", raw or "", flags=re.DOTALL)
    match = re.search(r"\[.*\]", cleaned, flags=re.DOTALL)
    if not match:
        return []
    try:
        items = json.loads(match.group(0))
    except Exception:
        return []
    if not isinstance(items, list):
        return []
    out: list[str] = []
    for item in items:
        if isinstance(item, str):
            q = item.strip().strip('"').strip("'")
            if 6 <= len(q) <= 120 and q not in out:
                out.append(q)
        if len(out) >= limit:
            break
    return out


# ---------------------------------------------------------------- ingestion
def generate_suggestions(docs, n: int = 3) -> list[str]:
    """Ask the LLM for example questions about the document, always in Finnish."""
    pages = [d.text.strip() for d in docs if d.text and d.text.strip()]
    if not pages:
        return []
    step = max(1, len(pages) // 8)
    sample = "\n\n".join(p[:750] for p in pages[::step][:8])
    prompt = (
        "Alla on katkelmia dokumentista. Muotoile niiden sisällön pohjalta "
        f"{n} lyhyttä ja täsmällistä kysymystä, joihin katkelmat antavat vastauksen.\n"
        "Säännöt:\n"
        "- Kirjoita kysymykset AINA suomeksi, vaikka aineisto olisi englanniksi tai muulla kielellä.\n"
        "- Enintään 80 merkkiä per kysymys.\n"
        "- Ei numerointia tai luettelomerkkejä.\n"
        "- Älä mainitse sanoja 'dokumentti', 'aineisto', 'liite' tai 'teksti'.\n"
        "Palauta VAIN JSON-taulukko merkkijonoja, ei muuta tekstiä.\n\n"
        f"KATKELMAT:\n{sample}"
    )
    raw = Settings.llm.chat([ChatMessage(role="user", content=prompt)]).message.content or ""
    return _parse_json_string_array(raw, n)


def generate_followups(
    question: str,
    answer: str,
    context_text: str,
    prior_questions: list[str] | None = None,
    n: int = 3,
    model_name: str | None = None,
) -> list[str]:
    """Generate concise follow-up questions after an answer, always in Finnish."""
    q_clean = (question or "").strip()
    a_clean = (answer or "").strip()
    if not q_clean or not a_clean:
        return []

    seen_lower = {q_clean.lower()}
    recent_prior: list[str] = []
    for pq in prior_questions or []:
        if isinstance(pq, str) and pq.strip():
            cleaned = pq.strip()
            seen_lower.add(cleaned.lower())
            recent_prior.append(cleaned)

    avoid_block = ""
    if recent_prior:
        avoid_block = (
            "Älä toista tai muotoile uudelleen näitä aiempia kysymyksiä tai ehdotuksia:\n- "
            + "\n- ".join(recent_prior[-8:])
            + "\n\n"
        )

    prompt = (
        "Alla on keskustelun kysymys, annettu vastaus ja lähdeaineiston katkelmia. "
        f"Ehdota {n} luontevaa jatkokysymystä, jotka syventävät aihetta tai kartoittavat "
        "aiheeseen liittyviä tärkeitä yksityiskohtia.\n"
        "Säännöt:\n"
        "- Kirjoita jatkokysymykset AINA suomeksi, vaikka aineisto, kysymys tai vastaus olisi englanniksi.\n"
        "- Enintään 85 merkkiä per kysymys.\n"
        "- Ei numerointia tai luettelomerkkejä.\n"
        "- Älä toista jo kysyttyä kysymystä tai aiemmin ehdotettuja jatkokysymyksiä.\n"
        "Palauta VAIN JSON-taulukko merkkijonoja, ei muuta tekstiä.\n\n"
        f"{avoid_block}"
        f"KYSYMYS:\n{q_clean[:300]}\n\n"
        f"VASTAUS:\n{a_clean[:700]}\n\n"
        f"LÄHDEKATKELMAT:\n{context_text[:600]}"
    )
    try:
        followup_llm = build_llm(
            model_name=model_name,
            temperature=max(TEMPERATURE, 0.45),
            timeout=20,
        )
        raw = followup_llm.chat([ChatMessage(role="user", content=prompt)]).message.content or ""
        items = _parse_json_string_array(raw, n + 3)
        filtered = [q for q in items if q.lower() not in seen_lower][:n]
        print(f"[followups] raw={raw!r}", flush=True)
        print(f"[followups] filtered={filtered!r}", flush=True)
        return filtered
    except Exception as e:
        print(f"Follow-up generation failed: {e}", flush=True)
        return []


def purge_vectors(doc_id: str) -> None:
    try:
        client.delete(
            collection_name=COLLECTION,
            points_selector=qmodels.FilterSelector(
                filter=qmodels.Filter(
                    must=[qmodels.FieldCondition(key="doc_id", match=qmodels.MatchValue(value=doc_id))]
                )
            ),
        )
    except Exception as e:
        print(f"Error deleting vectors for {doc_id} from Qdrant: {e}")


def remove_document(doc_id: str) -> None:
    path = UPLOAD_DIR / f"{doc_id}.pdf"
    if path.exists():
        try:
            path.unlink()
        except Exception as e:
            print(f"Error removing file {path}: {e}")
    delete_pdf_media(doc_id, MEDIA_DIR)
    purge_vectors(doc_id)
    DOCS.pop(doc_id, None)
    save_state()


def ingest(doc_id: str, path: Path) -> None:
    """Runs in a background thread so the upload request returns immediately."""
    try:
        cid = DOCS[doc_id]["conversation_id"]
        DOCS[doc_id]["status"] = "processing"
        save_state()
        docs = SimpleDirectoryReader(input_files=[str(path)]).load_data()
        try:
            media_manifest = extract_pdf_media(
                pdf_path=path,
                doc_id=doc_id,
                output_root=MEDIA_DIR,
                url_prefix=MEDIA_URL_PREFIX,
            )
        except Exception as media_err:
            print(f"Media extraction failed for {doc_id}: {media_err}", flush=True)
            media_manifest = None

        for d in docs:
            page_image_url = get_page_image_url(
                media_manifest,
                d.metadata.get("page_label"),
                prefer_embedded=True,
                skip_toc_pages=True,
            )
            d.metadata.update(
                doc_id=doc_id,
                conversation_id=cid,
                source=DOCS[doc_id]["name"],
                image_url=page_image_url,
            )
            d.excluded_embed_metadata_keys = ["doc_id", "conversation_id", "image_url"]
            d.excluded_llm_metadata_keys = ["doc_id", "conversation_id", "image_url"]
        VectorStoreIndex.from_documents(docs, storage_context=storage_context)
        if doc_id not in DOCS:
            delete_pdf_media(doc_id, MEDIA_DIR)
            purge_vectors(doc_id)
            return
        DOCS[doc_id].update(
            status="ready",
            pages=len(docs),
            media=media_manifest,
            suggestions=[],
            suggestions_status="pending",
        )
        save_state()
        try:
            suggestions = generate_suggestions(docs)
        except Exception as e:
            print(f"Suggestion generation failed for {doc_id}: {e}")
            suggestions = []
        if doc_id in DOCS:
            DOCS[doc_id].update(
                suggestions=suggestions,
                suggestions_status="ready" if suggestions else "failed",
            )
            save_state()
    except Exception as e:
        if doc_id in DOCS:
            DOCS[doc_id].update(status="failed", error=str(e))
            save_state()


# ---------------------------------------------------------------- conversations
@app.post("/api/conversations", status_code=201)
def create_conversation():
    cid = uuid.uuid4().hex[:12]
    now = time.time()
    CONVERSATIONS[cid] = {
        "id": cid,
        "title": DEFAULT_TITLE,
        "created_at": now,
        "updated_at": now,
        "messages": [],
    }
    save_state()
    return conv_summary(CONVERSATIONS[cid])


@app.get("/api/conversations")
def list_conversations():
    items = [conv_summary(c) for c in CONVERSATIONS.values()]
    return sorted(items, key=lambda c: c["updated_at"], reverse=True)


@app.get("/api/conversations/{cid}")
def get_conversation(cid: str):
    conv = get_conv(cid)
    return {**conv_summary(conv), "messages": conv["messages"], "documents": conv_docs(cid)}


@app.delete("/api/conversations/{cid}")
def delete_conversation(cid: str):
    get_conv(cid)
    for d in conv_docs(cid):
        remove_document(d["id"])
    CONVERSATIONS.pop(cid, None)
    save_state()
    return {"status": "deleted", "id": cid}


# ---------------------------------------------------------------- documents
@app.post("/api/conversations/{cid}/documents", status_code=202)
async def upload(cid: str, file: UploadFile, bg: BackgroundTasks):
    conv = get_conv(cid)
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(400, "PDF only")
    doc_id = uuid.uuid4().hex[:12]
    path = UPLOAD_DIR / f"{doc_id}.pdf"
    path.write_bytes(await file.read())
    DOCS[doc_id] = {
        "id": doc_id,
        "doc_id": doc_id,
        "conversation_id": cid,
        "name": file.filename,
        "status": "queued",
    }
    conv["updated_at"] = time.time()
    save_state()
    bg.add_task(ingest, doc_id, path)
    return DOCS[doc_id]


@app.get("/api/conversations/{cid}/documents")
def list_conversation_documents(cid: str):
    get_conv(cid)
    return conv_docs(cid)


@app.get("/api/documents")
def list_documents():
    return list(DOCS.values())


@app.delete("/api/documents/{doc_id}")
async def delete_document(doc_id: str):
    if doc_id not in DOCS:
        raise HTTPException(404, "Document not found")
    remove_document(doc_id)
    return {"status": "deleted", "doc_id": doc_id}


# ---------------------------------------------------------------- models
class SwitchModelRequest(BaseModel):
    model: str
    unload_existing: bool = True


def _get_management_base_url() -> str:
    explicit = os.getenv("LM_STUDIO_BASE_URL", "").strip().rstrip("/")
    if explicit:
        return explicit.removesuffix("/v1")
    return LLM_BASE_URL.strip().rstrip("/").removesuffix("/v1")


def _is_embedding_instance(model_key: str, instance_id: str) -> bool:
    combined = f"{model_key} {instance_id}".lower()
    if EMBED_MODEL and EMBED_MODEL.lower() in combined:
        return True
    return any(hint in combined for hint in EMBED_HINTS)


@app.get("/api/models")
async def list_models():
    base_url = LLM_BASE_URL.rstrip("/")
    headers = {"Authorization": f"Bearer {LLM_API_KEY}"} if LLM_API_KEY else {}
    models: list[str] = []
    source = "fallback"

    try:
        async with httpx.AsyncClient(timeout=4.0) as http_client:
            resp = await http_client.get(f"{base_url}/models", headers=headers)
            if resp.status_code == 200:
                payload = resp.json()
                raw_items = payload.get("data", []) if isinstance(payload, dict) else []
                for item in raw_items:
                    mid = item.get("id") if isinstance(item, dict) else None
                    if isinstance(mid, str):
                        cleaned = mid.strip()
                        if (
                            cleaned
                            and cleaned != EMBED_MODEL
                            and not any(h in cleaned.lower() for h in EMBED_HINTS)
                            and cleaned not in models
                        ):
                            models.append(cleaned)
                source = "upstream"
    except Exception as e:
        print(f"Failed to fetch upstream models: {e}", flush=True)

    if LLM_MODEL and LLM_MODEL not in models:
        models.insert(0, LLM_MODEL)

    return {
        "default_model": LLM_MODEL,
        "models": models,
        "source": source,
    }


@app.post("/api/models/select")
async def select_model(req: SwitchModelRequest) -> dict[str, Any]:
    target_model = req.model.strip()
    if not target_model:
        raise HTTPException(status_code=400, detail="Mallin nimi ei voi olla tyhjä.")

    mgmt_url = _get_management_base_url()
    headers = {"Authorization": f"Bearer {LLM_API_KEY}"} if LLM_API_KEY else {}
    unloaded_ids: list[str] = []

    try:
        async with httpx.AsyncClient(timeout=300.0) as http_client:
            if req.unload_existing:
                models_resp = await http_client.get(f"{mgmt_url}/api/v1/models", headers=headers)
                models_resp.raise_for_status()
                payload = models_resp.json()

                entries = (
                    payload.get("data")
                    if isinstance(payload, dict) and isinstance(payload.get("data"), list)
                    else payload
                )
                if isinstance(payload, dict) and isinstance(payload.get("models"), list):
                    entries = payload["models"]

                if isinstance(entries, list):
                    for entry in entries:
                        if not isinstance(entry, dict):
                            continue
                        model_key = str(
                            entry.get("key") or entry.get("id") or entry.get("model") or ""
                        )
                        instances = entry.get("loaded_instances") or []
                        for inst in instances:
                            inst_id = inst.get("id") if isinstance(inst, dict) else None
                            if not isinstance(inst_id, str) or not inst_id:
                                continue
                            if inst_id == target_model:
                                continue
                            if _is_embedding_instance(model_key, inst_id):
                                continue

                            unload_resp = await http_client.post(
                                f"{mgmt_url}/api/v1/models/unload",
                                headers=headers,
                                json={"instance_id": inst_id},
                            )
                            unload_resp.raise_for_status()
                            unloaded_ids.append(inst_id)

            load_resp = await http_client.post(
                f"{mgmt_url}/api/v1/models/load",
                headers=headers,
                json={"model": target_model},
            )
            load_resp.raise_for_status()

            return {
                "status": "ok",
                "model": target_model,
                "unloaded": unloaded_ids,
                "load_response": load_resp.json() if load_resp.content else {},
            }
    except httpx.HTTPStatusError as exc:
        raise HTTPException(
            status_code=exc.response.status_code,
            detail=f"LM Studio API -virhe: {exc.response.text}",
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Mallin vaihto epäonnistui: {exc}")


# ---------------------------------------------------------------- query
class Query(BaseModel):
    question: str
    conversation_id: str
    model: str | None = None


class ThinkStripper:
    """Removes <think>...</think> blocks from a token stream, even when tags are split across chunks."""

    OPEN, CLOSE = "<think>", "</think>"

    def __init__(self) -> None:
        self.buf = ""
        self.in_think = False

    @staticmethod
    def _partial_suffix(text: str, tag: str) -> int:
        for n in range(min(len(tag) - 1, len(text)), 0, -1):
            if tag.startswith(text[-n:]):
                return n
        return 0

    def feed(self, chunk: str) -> str:
        self.buf += chunk
        out = ""
        while True:
            tag = self.CLOSE if self.in_think else self.OPEN
            pos = self.buf.find(tag)
            if pos != -1:
                if not self.in_think:
                    out += self.buf[:pos]
                self.buf = self.buf[pos + len(tag):]
                self.in_think = not self.in_think
                continue
            keep = self._partial_suffix(self.buf, tag)
            emit_upto = len(self.buf) - keep
            if not self.in_think:
                out += self.buf[:emit_upto]
            self.buf = self.buf[emit_upto:]
            return out

    def flush(self) -> str:
        out = "" if self.in_think else self.buf
        self.buf = ""
        return out


def sse(event: str, data) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _is_cover_or_toc_entry(entry: dict[str, Any] | None) -> bool:
    if not isinstance(entry, dict):
        return False
    return bool(entry.get("is_toc_like") or entry.get("is_cover_like"))


def _resolve_source_image_url(
    doc_id: Any,
    page_label: Any,
    metadata_image_url: Any,
    context_text: str = "",
    allow_toc_fallback: bool = False,
    exclude_urls: set[str] | None = None,
) -> str | None:
    excluded = exclude_urls or set()

    def _clean_url(val: Any) -> str | None:
        if not isinstance(val, str):
            return None
        cleaned = val.strip()
        if not cleaned or cleaned in excluded:
            return None
        return cleaned

    if not doc_id:
        return _clean_url(metadata_image_url)

    doc_entry = DOCS.get(str(doc_id))
    media_manifest = doc_entry.get("media") if isinstance(doc_entry, dict) else None
    entry = get_page_entry(media_manifest, page_label)

    if _is_cover_or_toc_entry(entry) and not allow_toc_fallback:
        return None

    resolved = get_best_image_for_text(
        media_manifest=media_manifest,
        page_label=page_label,
        query_or_chunk_text=context_text,
        prefer_embedded=True,
        skip_toc_pages=not allow_toc_fallback,
        exclude_urls=excluded,
    )
    cleaned_resolved = _clean_url(resolved)
    if cleaned_resolved:
        return cleaned_resolved

    # Jos metadata_image_url osoittaa kansi-/sisällysluettelosivulle, älä käytä sitä oletuksena
    if isinstance(entry, dict) and _is_cover_or_toc_entry(entry) and not allow_toc_fallback:
        return None

    return _clean_url(metadata_image_url)


@app.post("/api/query")
async def query(q: Query):
    t0 = time.time()
    conv = get_conv(q.conversation_id)
    active_model = (q.model or "").strip() or LLM_MODEL
    llm_client = build_llm(model_name=active_model, temperature=TEMPERATURE, timeout=300)

    is_list_question = bool(
        re.search(
            r"\b(lista|listaa|luettele|esimerkkiä|esimerkkejä|kohtaa|vaihtoehtoa|ruokaa|ruokia|tyyppiä|tyyppejä|tapaa|tapoja|syytä|syitä|ominaisuutta|ominaisuuksia)\b",
            q.question.lower(),
        )
        or re.search(
            r"\b\d+\s+(esimerkkiä|kohtaa|vaihtoehtoa|ruokaa|tyyppiä|tapaa|syytä|ominaisuutta)\b",
            q.question.lower(),
        )
    )
    effective_top_k = max(TOP_K, 18) if is_list_question else max(TOP_K, 12)
    effective_hybrid_top_k = max(HYBRID_TOP_K, 18) if is_list_question else max(HYBRID_TOP_K, 12)

    nodes = []
    if any(d["status"] == "ready" for d in conv_docs(conv["id"])):
        retriever = index.as_retriever(
            vector_store_query_mode="hybrid",
            similarity_top_k=effective_top_k,
            sparse_top_k=effective_top_k,
            hybrid_top_k=effective_hybrid_top_k,
            filters=MetadataFilters(
                filters=[MetadataFilter(key="conversation_id", value=conv["id"])]
            ),
        )
        nodes = await retriever.aretrieve(q.question)
    retrieval_ms = int((time.time() - t0) * 1000)

    # Järjestetään osumat pistemäärän mukaan ja suositaan ei-kansi-/ei-sisällysluettelosivuja
    def _is_excluded_page(node: Any) -> bool:
        d_id = node.metadata.get("doc_id")
        p_lbl = node.metadata.get("page_label")
        if not d_id:
            return False
        doc_entry = DOCS.get(str(d_id))
        media_manifest = doc_entry.get("media") if isinstance(doc_entry, dict) else None
        return _is_cover_or_toc_entry(get_page_entry(media_manifest, p_lbl))

    ranked_pairs = sorted(
        enumerate(nodes),
        key=lambda item: (
            0 if _is_excluded_page(item[1]) else 1,
            float(item[1].score or 0.0),
        ),
        reverse=True,
    )

    non_excluded_pairs = [pair for pair in ranked_pairs if not _is_excluded_page(pair[1])]
    candidate_pool = non_excluded_pairs if non_excluded_pairs else ranked_pairs

    high_conf_pairs = [
        pair for pair in candidate_pool if float(pair[1].score or 0.0) > MIN_SPECIFIC_IMAGE_SCORE
    ]
    if is_list_question:
        eligible_pairs = high_conf_pairs if high_conf_pairs else candidate_pool
    else:
        eligible_pairs = high_conf_pairs if high_conf_pairs else candidate_pool[:1]

    eligible_node_ids = {id(n) for _, n in eligible_pairs if float(n.score or 0.0) > 0.0}

    used_image_urls: set[str] = set()
    image_by_node_idx: dict[int, str | None] = {i: None for i in range(len(nodes))}

    for orig_idx, n in ranked_pairs:
        if id(n) not in eligible_node_ids:
            continue

        combined_ctx = f"{q.question}\n{(n.text or '')[:450]}"
        img_url = _resolve_source_image_url(
            n.metadata.get("doc_id"),
            n.metadata.get("page_label"),
            n.metadata.get("image_url"),
            context_text=combined_ctx,
            allow_toc_fallback=False,
            exclude_urls=used_image_urls,
        )
        if img_url and img_url not in used_image_urls:
            used_image_urls.add(img_url)
            image_by_node_idx[orig_idx] = img_url

    raw_sources = []
    for i, n in enumerate(nodes):
        raw_sources.append(
            {
                "n": i + 1,
                "doc_id": n.metadata.get("doc_id"),
                "source": n.metadata.get("source"),
                "page": n.metadata.get("page_label"),
                "score": round(n.score or 0, 4),
                "snippet": n.text[:240] if n.text else "No text extracted",
                "image_url": image_by_node_idx.get(i),
            }
        )

    limit_sources = 16 if is_list_question else min(len(raw_sources), 12)
    sources = raw_sources[:limit_sources]
    for idx, s in enumerate(sources):
        s["n"] = idx + 1

    log_entry = {
        "id": uuid.uuid4().hex[:12],
        "conversation_id": conv["id"],
        "ts": time.time(),
        "question": q.question,
        "model": active_model,
        "retrieved": len(nodes),
        "scores": [s["score"] for s in sources],
        "retrieval_ms": retrieval_ms,
        "answer_ms": None,
        "total_ms": None,
        "sources": sources,
        "answer": "",
        "error": None,
    }
    SEARCH_LOG.append(log_entry)
    del SEARCH_LOG[:-MAX_LOG_ENTRIES]

    prior_questions = [
        m.get("text", "")
        for m in conv.get("messages", [])
        if m.get("sender") == "user" and m.get("text")
    ]
    for m in conv.get("messages", []):
        if m.get("sender") == "assistant":
            for fq in m.get("followups") or []:
                if isinstance(fq, str) and fq.strip():
                    prior_questions.append(fq.strip())

    assistant_msg = {
        "id": uuid.uuid4().hex[:12],
        "sender": "assistant",
        "text": "",
        "model": active_model,
        "sources": sources,
        "followups": [],
        "retrieval_ms": retrieval_ms,
        "answer_ms": None,
        "total_ms": None,
    }
    conv["messages"] += [
        {"id": uuid.uuid4().hex[:12], "sender": "user", "text": q.question},
        assistant_msg,
    ]
    if conv["title"] == DEFAULT_TITLE:
        doc_names = [d.get("name", "") for d in conv_docs(conv["id"]) if d.get("name")]
        conv["title"] = make_title(q.question, doc_names)
    conv["updated_at"] = time.time()
    save_state()

    def finalize() -> None:
        text = log_entry["answer"]
        if log_entry["error"]:
            text += f"\n\n⚠️ *Virhe: LLM server error: {log_entry['error']}*"
        assistant_msg["text"] = text
        assistant_msg["answer_ms"] = log_entry["answer_ms"]
        assistant_msg["total_ms"] = log_entry["total_ms"]
        conv["updated_at"] = time.time()
        save_state()

    if not nodes:
        async def empty():
            try:
                yield sse("sources", [])
                msg = "No relevant documents found. Upload a document to this conversation first."
                log_entry["answer"] = msg
                now_ms = int((time.time() - t0) * 1000)
                log_entry["answer_ms"] = now_ms
                log_entry["total_ms"] = now_ms
                yield sse("token", msg)
                yield sse("done", {"retrieval_ms": retrieval_ms, "answer_ms": now_ms, "total_ms": now_ms})
            finally:
                finalize()
        return StreamingResponse(empty(), media_type="text/event-stream")

    context = "\n\n".join(
        f"[{s['n']}] ({s['source']}, p.{s['page']}) {n.text}" for s, n in zip(sources, nodes)
    )
    messages = [
        ChatMessage(role="system", content=SYSTEM_PROMPT.format(context=context)),
        ChatMessage(role="user", content=q.question),
    ]

    async def stream():
        yield sse("sources", sources)
        stripper = ThinkStripper() if STRIP_THINK else None
        try:
            async for chunk in await llm_client.astream_chat(messages):
                text = chunk.delta or ""
                if stripper:
                    text = stripper.feed(text)
                if text:
                    log_entry["answer"] += text
                    yield sse("token", text)
            if stripper:
                tail = stripper.flush()
                if tail:
                    log_entry["answer"] += tail
                    yield sse("token", tail)

            answer_ms = int((time.time() - t0) * 1000)
            log_entry["answer_ms"] = answer_ms
            assistant_msg["answer_ms"] = answer_ms
            yield sse(
                "done",
                {
                    "retrieval_ms": retrieval_ms,
                    "answer_ms": answer_ms,
                    "total_ms": answer_ms,
                },
            )

            followups = await asyncio.to_thread(
                generate_followups,
                q.question,
                log_entry["answer"],
                context,
                prior_questions,
                3,
                active_model,
            )
            if followups:
                assistant_msg["followups"] = followups
                yield sse("followups", followups)

            log_entry["total_ms"] = int((time.time() - t0) * 1000)
            assistant_msg["total_ms"] = log_entry["total_ms"]
        except Exception as e:
            log_entry["error"] = str(e)
            yield sse("error", {"message": f"LLM server error: {e}"})
        finally:
            finalize()

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ---------------------------------------------------------------- admin
@app.get("/api/admin/search-logs")
def search_logs():
    heavy = {"answer", "sources"}
    return [{k: v for k, v in e.items() if k not in heavy} for e in SEARCH_LOG[-100:]]


@app.get("/api/admin/search-logs/{log_id}")
def search_log_detail(log_id: str):
    for e in reversed(SEARCH_LOG):
        if e["id"] == log_id:
            return e
    raise HTTPException(404, "Log entry not found")


@app.get("/api/health")
def health():
    return {"llm": LLM_MODEL, "embeddings": EMBED_MODEL, "llm_base_url": LLM_BASE_URL, "docs": len(DOCS)}