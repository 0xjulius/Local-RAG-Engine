from __future__ import annotations

import os
from typing import Any

import httpx
from fastapi import APIRouter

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


def _get_default_model() -> str:
    return os.getenv("LLM_MODEL", "local-model").strip()


def _get_base_url() -> str:
    return os.getenv("LLM_BASE_URL", "http://host.docker.internal:1234/v1").rstrip("/")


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