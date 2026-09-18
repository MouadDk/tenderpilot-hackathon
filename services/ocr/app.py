from io import BytesIO
from threading import Lock

import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from PIL import Image
from paddleocr import PaddleOCR

app = FastAPI(title="TenderPilot PaddleOCR", version="1.0.0")
inference_lock = Lock()
ocr = PaddleOCR(
    ocr_version="PP-OCRv6",
    device="cpu",
    enable_mkldnn=False,
    text_detection_model_name="PP-OCRv6_tiny_det",
    text_recognition_model_name="PP-OCRv6_tiny_rec",
    use_doc_orientation_classify=False,
    use_doc_unwarping=False,
    use_textline_orientation=False,
)
# Fail container startup if the installed CPU inference backend cannot execute
# the selected model. This keeps the health endpoint honest.
list(ocr.predict(np.full((64, 256, 3), 255, dtype=np.uint8), text_rec_score_thresh=0.0))


@app.get("/health")
def health():
    return {"status": "ok", "engine": "paddleocr", "model": "PP-OCRv6-tiny"}


@app.post("/ocr")
def recognize(file: UploadFile = File(...)):
    if file.content_type not in {"image/png", "image/jpeg"}:
        raise HTTPException(status_code=415, detail="Expected a PNG or JPEG image")

    try:
        image = Image.open(BytesIO(file.file.read())).convert("RGB")
    except Exception as error:
        raise HTTPException(status_code=400, detail="Invalid image") from error

    with inference_lock:
        results = list(ocr.predict(np.asarray(image), text_rec_score_thresh=0.0))

    if not results:
        return {"engine": "paddleocr", "text": "", "confidence": 0.0}

    payload = results[0].json
    prediction = payload.get("res", payload)
    raw_texts = [str(value).strip() for value in prediction.get("rec_texts", [])]
    texts = [value for value in raw_texts if value]
    scores = [float(value) for value in prediction.get("rec_scores", [])]
    polygons = prediction.get("rec_polys", prediction.get("dt_polys", []))
    confidence = sum(scores) / len(scores) if scores else 0.0
    regions = []
    for index, text in enumerate(raw_texts):
        if not text:
            continue
        if index >= len(polygons):
            break
        polygon = np.asarray(polygons[index], dtype=float).tolist()
        regions.append({
            "text": text,
            "confidence": max(0.0, min(1.0, scores[index] if index < len(scores) else 0.0)),
            "polygon": polygon,
            "imageWidth": image.width,
            "imageHeight": image.height,
        })

    return {
        "engine": "paddleocr",
        "model": "PP-OCRv6-tiny",
        "text": "\n".join(texts),
        "confidence": max(0.0, min(1.0, confidence)),
        "lineCount": len(texts),
        "regions": regions,
    }
