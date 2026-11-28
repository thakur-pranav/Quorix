"""Sentence embeddings (SPEC section 5.5): all-MiniLM-L6-v2, run locally, lazy-loaded.

Text -> a vector of floats where similar meaning means a similar direction. Vectors are
L2-normalised (length 1), so cosine similarity is just the dot product.

The model runs on ONNX Runtime, not PyTorch. Same weights, so the same vectors (pinned by
tests/test_embeddings.py against vectors from the original sentence-transformers version),
at about 2.5x less memory: PyTorch is a training framework, and we only run the model.
That means doing by hand the two steps sentence-transformers did for us: tokenising, and
mean pooling + normalising the model's per-token output into one vector per text.

Call through the module (`embeddings.embed(...)`), so tests can swap in a fake embedder.
"""

from __future__ import annotations

import threading
from typing import TYPE_CHECKING

import numpy as np

from app.config import settings

if TYPE_CHECKING:
    import onnxruntime
    from tokenizers import Tokenizer

_model: tuple[Tokenizer, onnxruntime.InferenceSession] | None = None
_lock = threading.Lock()


def _load() -> tuple[Tokenizer, onnxruntime.InferenceSession]:
    import onnxruntime  # heavy imports: on demand
    from huggingface_hub import hf_hub_download
    from tokenizers import Tokenizer

    def fetch(filename: str) -> str:
        # From the local cache (the Docker image bakes both files in, HF_HUB_OFFLINE=1);
        # downloads only on a fresh dev machine. The revision pins the exact files.
        return hf_hub_download(settings.embedding_model, filename, revision=settings.embedding_model_revision)

    tokenizer = Tokenizer.from_file(fetch("tokenizer.json"))
    tokenizer.enable_truncation(max_length=settings.embedding_max_tokens)  # counts [CLS] and [SEP]
    tokenizer.enable_padding()  # pad each batch to its longest text, with [PAD] (id 0)

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = settings.embedding_threads
    # The arena is a memory pool that grows to the largest batch ever seen and never shrinks.
    # Off: memory is returned after each batch (measured: same speed here, a third of the peak).
    options.enable_cpu_mem_arena = False
    session = onnxruntime.InferenceSession(
        fetch(settings.embedding_onnx_file), sess_options=options, providers=["CPUExecutionProvider"]
    )
    return tokenizer, session


def _get_model() -> tuple[Tokenizer, onnxruntime.InferenceSession]:
    """Load the model once, on first use, even if many threads ask at the same moment.

    Double-checked locking: the first check skips the lock on the fast path (model already
    loaded); the second check, inside the lock, stops two threads that both saw `None`
    from loading it twice.
    """
    global _model
    if _model is None:
        with _lock:
            if _model is None:
                _model = _load()
    return _model


def dimension() -> int:
    """Vector size, read from the model (384 for MiniLM), never hard-coded (SPEC section 9 #5)."""
    _, session = _get_model()
    size = session.get_outputs()[0].shape[-1]  # [batch, tokens, hidden]: hidden is a fixed int
    if not isinstance(size, int):
        raise RuntimeError(f"{settings.embedding_model} does not report an embedding dimension")
    return size


def _embed_batch(texts: list[str]) -> np.ndarray:
    tokenizer, session = _get_model()
    encoded = tokenizer.encode_batch(texts)
    ids = np.array([e.ids for e in encoded], dtype=np.int64)
    mask = np.array([e.attention_mask for e in encoded], dtype=np.int64)
    # One vector per token: shape [batch, tokens, 384].
    tokens = session.run(None, {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)})[0]
    # Mean pooling, as the model was trained: average the real tokens, ignoring padding.
    weights = mask[..., np.newaxis].astype(np.float32)
    pooled = (tokens * weights).sum(axis=1) / np.clip(weights.sum(axis=1), 1e-9, None)
    # Length 1, so cosine similarity = dot product (what pgvector's search relies on).
    return pooled / np.clip(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12, None)


def embed(texts: list[str]) -> list[list[float]]:
    """Embed many texts in batches. Output vectors have length 1."""
    if not texts:
        return []
    size = settings.embedding_batch_size
    vectors = np.vstack([_embed_batch(texts[i : i + size]) for i in range(0, len(texts), size)])
    return [[float(x) for x in row] for row in vectors]


def embed_one(text: str) -> list[float]:
    return embed([text])[0]
