"""Extract page renders and embedded images from PDF documents for RAG retrieval and UI display."""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

try:
    import fitz  # PyMuPDF
except ImportError as exc:  # pragma: no cover
    fitz = None  # type: ignore[assignment]
    _IMPORT_ERROR = exc
else:
    _IMPORT_ERROR = None


_STOPWORDS_FI_EN = {
    "että", "mutta", "joka", "jotka", "kun", "niin", "myös", "sekä", "tai", "ja",
    "on", "ovat", "oli", "olivat", "olla", "ei", "en", "emme", "eivät", "kuin",
    "the", "and", "for", "with", "from", "that", "this", "are", "was", "were",
    "into", "your", "have", "has", "will", "can", "all", "not", "but",
}


def _ensure_fitz() -> Any:
    if fitz is None:
        raise RuntimeError(
            "PyMuPDF (pymupdf / fitz) is required to extract PDF images. "
            "Install it with `pip install pymupdf`."
        ) from _IMPORT_ERROR
    return fitz


def _looks_like_toc(text: str) -> bool:
    """Heuristiikka sisällysluettelo- ja hakemistosivuille."""
    cleaned = text.strip()
    if not cleaned:
        return False
    lower = cleaned.lower()
    if re.search(r"\b(contents|table of contents|sisällysluettelo)\b", lower):
        # Jos teksti on lyhyt otsikko/sivu tai sisältää runsaasti numeroita/sivuviitteitä
        number_tokens = len(re.findall(r"\b\d{1,3}\b", cleaned))
        if len(cleaned) < 400 or number_tokens >= 6:
            return True
    # Paljon rivejä, joiden lopussa on sivunumero (esim. "Salad .... 27" tai "Mains 5")
    lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
    if len(lines) >= 6:
        numbered_lines = sum(1 for ln in lines if re.search(r"(?:\.{2,}|\s+)\d{1,3}$", ln))
        if numbered_lines / len(lines) >= 0.45:
            return True
    return False


def _looks_like_cover_or_back_cover(
    text: str,
    page_num: int,
    page_count: int,
    has_embedded_image: bool = False,
) -> bool:
    """Heuristiikka kansi- ja takakansisivuille, joissa ei yleensä ole varsinaista sisältökuvaa."""
    cleaned = " ".join((text or "").split()).strip()
    lower = cleaned.lower()

    is_edge_page = page_num == 1 or (page_count > 1 and page_num == page_count)
    if not is_edge_page:
        return False

    # Selkeät kansi-, takakansi- ja julkaisutietomerkinnät
    if re.search(
        r"\b(isbn|issn|back cover|takakansi|front cover|etusivu|all rights reserved|kaikki oikeudet pidätetään|kustantaja|printed in)\b",
        lower,
    ) and len(cleaned) < 700:
        return True

    # Jos sivulla on kuvateksti tai kaavio-/kuvaviittaus, kyseessä on todennäköisesti sisältösivu
    has_caption_or_figure_ref = bool(
        re.search(
            r"\b(kuva|fig\.?|figure|kaavio|diagram|chart|graph|table|annos)\s*\d*",
            lower,
        )
    )
    if has_caption_or_figure_ref:
        return False

    # Jos reunasivulla on upotettu kuva, vaaditaan erittäin niukka teksti (alle 80 merkkiä),
    # jotta kuvapainotteinen sivu (esim. iso kuva + lyhyt kuvateksti/otsikko) ei suodatu pois.
    if has_embedded_image:
        return len(cleaned) < 80

    # Ilman upotettua kuvaa hyvin niukka reunasivu on todennäköisemmin kansi/välilehti
    return len(cleaned) < 160


def _is_usable_embedded_image(width: int, height: int, min_size: int) -> bool:
    """Suodattaa pois liian pienet ikonit ja ohuet viivat/palkit."""
    if width < min_size or height < min_size:
        return False
    ratio = max(width, height) / max(1, min(width, height))
    # Estetään äärimmäiset bannerit/viivat (esim. 1200x20)
    if ratio > 4.5:
        return False
    return True


def _bbox_distance(
    a: tuple[float, float, float, float],
    b: tuple[float, float, float, float],
) -> float:
    """Etäisyys kahden suorakulmion välillä (0 jos päällekkäin tai lähellä)."""
    ax0, ay0, ax1, ay1 = a
    bx0, by0, bx1, by1 = b
    dx = max(0.0, bx0 - ax1, ax0 - bx1)
    dy = max(0.0, by0 - ay1, ay0 - by1)
    return (dx * dx + dy * dy) ** 0.5


def _extract_image_context(page: Any, img_rect: Any) -> str:
    """Kerää kuvan läheisyydessä olevat tekstilohkot (otsikot, kappaleet, kuvatekstit)."""
    try:
        blocks = page.get_text("blocks") or []
    except Exception:
        return ""

    if img_rect is None:
        try:
            full = " ".join((page.get_text("text") or "").split())
            return full[:450]
        except Exception:
            return ""

    rx0, ry0, rx1, ry1 = (
        float(img_rect.x0),
        float(img_rect.y0),
        float(img_rect.x1),
        float(img_rect.y1),
    )
    scored_chunks: list[tuple[float, str]] = []

    for blk in blocks:
        # PyMuPDF blocks: (x0, y0, x1, y1, text, block_no, block_type) — block_type 0 = text
        if len(blk) < 7 or blk[6] != 0:
            continue
        txt = " ".join(str(blk[4] or "").split()).strip()
        if not txt:
            continue

        bx0, by0, bx1, by1 = float(blk[0]), float(blk[1]), float(blk[2]), float(blk[3])
        dist = _bbox_distance((rx0, ry0, rx1, ry1), (bx0, by0, bx1, by1))

        # Suositaan hieman tekstiä suoraan kuvan alla/yläpuolella (kuvatekstit ja viereiset kappaleet)
        weight = dist
        if by0 >= ry1 - 4 and (by0 - ry1) < 90:
            weight *= 0.65
        elif by1 <= ry0 + 4 and (ry0 - by1) < 110:
            weight *= 0.75

        if dist < 260:
            scored_chunks.append((weight, txt))

    scored_chunks.sort(key=lambda item: item[0])
    combined: list[str] = []
    total_len = 0
    for _, txt in scored_chunks:
        if txt in combined:
            continue
        if total_len + len(txt) > 500:
            break
        combined.append(txt)
        total_len += len(txt)

    return " | ".join(combined)


def _extract_page_image_rect(page: Any, xref: int) -> Any:
    """Hakee kuvan suorakulmion sivulta, jos se esiintyy sivulla."""
    try:
        rects = page.get_image_rects(xref)
        if rects:
            return max(rects, key=lambda r: float(r.width) * float(r.height))
    except Exception:
        pass
    return None


def _rect_to_bbox(img_rect: Any) -> list[float] | None:
    if not img_rect:
        return None
    return [
        float(img_rect.x0),
        float(img_rect.y0),
        float(img_rect.x1),
        float(img_rect.y1),
    ]


def _tokenize_query(text: str) -> set[str]:
    tokens = re.findall(r"[A-Za-zÀ-ÖØ-öø-ÿ0-9_-]{3,}", (text or "").lower())
    return {t for t in tokens if t not in _STOPWORDS_FI_EN}


def extract_pdf_media(
    pdf_path: str | Path,
    doc_id: str,
    output_root: str | Path,
    url_prefix: str = "/api/media",
    render_pages: bool = True,
    extract_embedded: bool = True,
    dpi: int = 150,
    min_embedded_size: int = 140,
) -> dict[str, Any]:
    """Render PDF pages and/or extract embedded images for a given document."""
    mupdf = _ensure_fitz()
    src = Path(pdf_path)
    out_dir = Path(output_root) / doc_id
    out_dir.mkdir(parents=True, exist_ok=True)

    clean_prefix = url_prefix.rstrip("/")
    doc = mupdf.open(str(src))
    pages_data: dict[str, dict[str, Any]] = {}
    saved_by_xref: dict[int, dict[str, Any]] = {}

    try:
        zoom = dpi / 72.0
        matrix = mupdf.Matrix(zoom, zoom)
        page_count = len(doc)

        for idx in range(page_count):
            page_num = idx + 1
            page_key = str(page_num)
            page = doc[idx]

            page_text = ""
            try:
                page_text = page.get_text("text") or ""
            except Exception:
                page_text = ""

            normalized_text = " ".join(page_text.split())
            is_toc = _looks_like_toc(page_text)

            page_img_url: str | None = None
            page_img_path_str: str | None = None

            if render_pages:
                filename = f"page_{page_num:03d}.png"
                target_path = out_dir / filename
                pix = page.get_pixmap(matrix=matrix, alpha=False)
                pix.save(str(target_path))
                page_img_path_str = str(target_path)
                page_img_url = f"{clean_prefix}/{doc_id}/{filename}"

            embedded_list: list[dict[str, Any]] = []
            if extract_embedded:
                img_counter = 0
                seen_on_page: set[int] = set()
                for img_info in page.get_images(full=True):
                    xref = img_info[0]
                    if not xref or xref in seen_on_page:
                        continue
                    seen_on_page.add(xref)

                    if xref in saved_by_xref:
                        img_rect = _extract_page_image_rect(page, xref)
                        cached = dict(saved_by_xref[xref])
                        cached["bbox"] = _rect_to_bbox(img_rect)
                        cached["context_text"] = _extract_image_context(page, img_rect)
                        embedded_list.append(cached)
                        continue

                    try:
                        extracted = doc.extract_image(xref)
                    except Exception:
                        continue

                    width = int(extracted.get("width") or 0)
                    height = int(extracted.get("height") or 0)
                    img_bytes = extracted.get("image")
                    ext = str(extracted.get("ext") or "png").lower()

                    if not img_bytes or not _is_usable_embedded_image(
                        width, height, min_embedded_size
                    ):
                        continue

                    img_rect = _extract_page_image_rect(page, xref)
                    context_text = _extract_image_context(page, img_rect)

                    img_counter += 1
                    safe_ext = "jpg" if ext == "jpeg" else ext
                    emb_name = f"img_p{page_num:03d}_{img_counter:02d}.{safe_ext}"
                    emb_path = out_dir / emb_name
                    emb_path.write_bytes(img_bytes)

                    base_item = {
                        "url": f"{clean_prefix}/{doc_id}/{emb_name}",
                        "path": str(emb_path),
                        "width": width,
                        "height": height,
                        "area": width * height,
                    }
                    saved_by_xref[xref] = base_item

                    page_item = dict(base_item)
                    page_item["bbox"] = _rect_to_bbox(img_rect)
                    page_item["context_text"] = context_text
                    embedded_list.append(page_item)

                # Suurin upotettu kuva ensin
                embedded_list.sort(key=lambda item: int(item.get("area") or 0), reverse=True)

            best_embedded_url = (
                str(embedded_list[0]["url"])
                if embedded_list and embedded_list[0].get("url")
                else None
            )
            has_embedded_img = len(embedded_list) > 0
            is_cover = _looks_like_cover_or_back_cover(
                page_text,
                page_num,
                page_count,
                has_embedded_image=has_embedded_img,
            )

            pages_data[page_key] = {
                "page": page_num,
                "page_image_url": page_img_url,
                "page_image_path": page_img_path_str,
                "embedded_images": embedded_list,
                "best_embedded_url": best_embedded_url,
                "has_embedded_image": has_embedded_img,
                "is_toc_like": is_toc,
                "is_cover_like": is_cover,
                "text_len": len(normalized_text),
                "text_preview": normalized_text[:280],
            }
    finally:
        doc.close()

    return {
        "doc_id": doc_id,
        "page_count": len(pages_data),
        "pages": pages_data,
    }


def get_page_entry(
    media_manifest: dict[str, Any] | None,
    page_label: Any,
) -> dict[str, Any] | None:
    """Resolve the media manifest entry for a given page label."""
    if not media_manifest or page_label is None:
        return None
    pages = media_manifest.get("pages")
    if not isinstance(pages, dict):
        return None

    raw_label = str(page_label).strip()
    entry = pages.get(raw_label)
    if entry is None:
        digits = "".join(ch for ch in raw_label if ch.isdigit())
        if digits:
            entry = pages.get(str(int(digits)))
    return entry if isinstance(entry, dict) else None


def get_best_image_for_text(
    media_manifest: dict[str, Any] | None,
    page_label: Any,
    query_or_chunk_text: str = "",
    prefer_embedded: bool = True,
    skip_toc_pages: bool = True,
    exclude_urls: set[str] | None = None,
) -> str | None:
    """Valitsee sivulta parhaan kuvan tekstikontekstin ja kuvatekstien perusteella."""
    entry = get_page_entry(media_manifest, page_label)
    if not entry:
        return None
    if skip_toc_pages and (entry.get("is_toc_like") or entry.get("is_cover_like")):
        return None

    excluded = exclude_urls or set()
    embedded = entry.get("embedded_images") or []
    tokens = _tokenize_query(query_or_chunk_text)
    sparse_page_text = int(entry.get("text_len") or 0) < 160

    if prefer_embedded and isinstance(embedded, list) and embedded:
        candidates = [
            item
            for item in embedded
            if isinstance(item, dict) and item.get("url") and str(item["url"]) not in excluded
        ]
        # Jos kaikki sivun upotetut kuvat on jo käytetty, käytetään koko listaa fallbackina
        pool = candidates if candidates else [
            item for item in embedded if isinstance(item, dict) and item.get("url")
        ]

        if not pool:
            return str(entry["page_image_url"]) if entry.get("page_image_url") else None

        if not tokens:
            return str(pool[0]["url"])

        best_url: str | None = None
        best_score = -10**9

        for item in pool:
            ctx = str(item.get("context_text") or "").lower()
            score = 0.0
            for tok in tokens:
                if tok in ctx:
                    score += 3.0
                    if re.search(
                        rf"\b(kuva|fig\.?|figure|kaavio|diagram|chart|table)\s*\d*\s*[:.-]?\s*[^|]*\b{re.escape(tok)}",
                        ctx,
                    ):
                        score += 4.0

            # Kun sivulla on vain vähän leipätekstiä (esim. iso kuva), annetaan reilumpi pohja
            if sparse_page_text:
                score += 2.0

            # Pieni bonus suuremmasta koosta tasatilanteissa
            area = int(item.get("area") or 0)
            score += min(area / 250_000.0, 2.0)

            if score > best_score:
                best_score = score
                best_url = str(item["url"])

        min_required_score = 2.0 if sparse_page_text else 3.0
        if best_url and best_score >= min_required_score:
            return best_url

        return None

    if entry.get("page_image_url"):
        return str(entry["page_image_url"])

    return None


def get_page_image_url(
    media_manifest: dict[str, Any] | None,
    page_label: Any,
    prefer_embedded: bool = True,
    skip_toc_pages: bool = True,
) -> str | None:
    """Resolve the best preview image URL for a retrieved node's page_label."""
    entry = get_page_entry(media_manifest, page_label)
    if not entry:
        return None

    if skip_toc_pages and (entry.get("is_toc_like") or entry.get("is_cover_like")):
        return None

    if prefer_embedded:
        if entry.get("best_embedded_url"):
            return str(entry["best_embedded_url"])
        embedded = entry.get("embedded_images") or []
        if embedded and isinstance(embedded[0], dict) and embedded[0].get("url"):
            return str(embedded[0]["url"])

    if entry.get("page_image_url"):
        return str(entry["page_image_url"])

    embedded = entry.get("embedded_images") or []
    if embedded and isinstance(embedded[0], dict) and embedded[0].get("url"):
        return str(embedded[0]["url"])

    return None


def delete_pdf_media(doc_id: str, output_root: str | Path) -> None:
    """Remove extracted media files for a deleted document."""
    target_dir = Path(output_root) / doc_id
    if not target_dir.exists() or not target_dir.is_dir():
        return
    for child in target_dir.iterdir():
        try:
            child.unlink()
        except OSError:
            pass
    try:
        target_dir.rmdir()
    except OSError:
        pass


if __name__ == "__main__":
    default_root = os.getenv("MEDIA_DIR", "/data/uploads/images")
    print(f"pdf_media helper ready. Default media root: {default_root}")