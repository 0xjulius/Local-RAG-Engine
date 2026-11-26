from __future__ import annotations

import os
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(tags=["models"])

# Suodatetaan pois yleiset upotusmallit, jotta valikossa näkyvät keskustelumallit
EMBED_HINTS: tuple[str, ...] = (
    "embed",
    "bge-",
    "e5-",
    "nomic-embed",
    "gte-",
    "minilm",
    "snowflake-arctic-embed",
    "mxbai-embed",
)


class SwitchModelRequest(BaseModel):
    model: str
    unload_existing: bool = True


def _get_default_model() -> str:
    return os.getenv("LLM_MODEL", "local-model").strip()


def _get_base_url() -> str:
    return os.getenv("LLM_BASE_URL", "http://host.docker.internal:1234/v1").rstrip("/")


def _get_management_base_url() -> str:
    """
    Muuntaa esim. http://host.docker.internal:1234/v1 -> http://host.docker.internal:1234
    LM Studion /api/v1/models -hallintakutsuja varten.
    """
    explicit = os.getenv("LM_STUDIO_BASE_URL", "").strip().rstrip("/")
    if explicit:
        return explicit.removesuffix("/v1")
    base = _get_base_url()
    return base.removesuffix("/v1")


def _get_api_key() -> str:
    return os.getenv("LLM_API_KEY", "lm-studio").strip()


def _is_embedding_model(model_id: str) -> bool:
    lowered = model_id.lower()
    return any(hint in lowered for hint in EMBED_HINTS)


def _extract_model_ids(payload: Any) -> list[str]:
    if not isinstance(payload, dict):
        return []
    raw_items = payload.get("data")
    if not isinstance(raw_items, list):
        return []

    ids: list[str] = []
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        model_id = item.get("id")
        if not isinstance(model_id, str):
            continue
        cleaned = model_id.strip()
        if not cleaned or _is_embedding_model(cleaned):
            continue
        if cleaned not in ids:
            ids.append(cleaned)
    return ids


@router.get("/api/models")
async def get_available_models() -> dict[str, Any]:
    """
    Hakee saatavilla olevat / ladatut kielimallit LM Studion (tai muun
    OpenAI-yhteensopivan palvelimen) /models-rajapinnasta.
    """
    default_model = _get_default_model()
    base_url = _get_base_url()
    api_key = _get_api_key()

    headers: dict[str, str] = {}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    models: list[str] = []
    source = "fallback"

    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            response = await client.get(f"{base_url}/models", headers=headers)
            if response.status_code == 200:
                models = _extract_model_ids(response.json())
                source = "upstream"
    except Exception:
        # Jos LM Studio ei ole käynnissä tai /models ei ole saatavilla,
        # ei kaadeta käyttöliittymää vaan palautetaan oletusmalli.
        source = "fallback"

    if default_model and default_model not in models:
        models.insert(0, default_model)

    return {
        "default_model": default_model,
        "models": models,
        "source": source,
    }


@router.post("/api/models/select")
async def select_model(req: SwitchModelRequest) -> dict[str, Any]:
    """
    Purkaa nykyiset ladatut instanssit LM Studiossa ja lataa valitun mallin tilalle.
    """
    target_model = req.model.strip()
    if not target_model:
        raise HTTPException(status_code=400, detail="Mallin nimi ei voi olla tyhjä.")

    mgmt_url = _get_management_base_url()
    api_key = _get_api_key()
    headers: dict[str, str] = {}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    unloaded_ids: list[str] = []

    try:
        async with httpx.AsyncClient(timeout=300.0) as client:
            if req.unload_existing:
                models_resp = await client.get(f"{mgmt_url}/api/v1/models", headers=headers)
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
                        instances = entry.get("loaded_instances") or []
                        for inst in instances:
                            inst_id = inst.get("id") if isinstance(inst, dict) else None
                            if isinstance(inst_id, str) and inst_id and inst_id != target_model:
                                unload_resp = await client.post(
                                    f"{mgmt_url}/api/v1/models/unload",
                                    headers=headers,
                                    json={"instance_id": inst_id},
                                )
                                unload_resp.raise_for_status()
                                unloaded_ids.append(inst_id)

            load_resp = await client.post(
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