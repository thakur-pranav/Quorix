"""The ONNX embedder must reproduce the original sentence-transformers (PyTorch) vectors.

Every chunk already stored was embedded by the PyTorch version, and a query is only comparable
to them if both come from the same function. tests/fixtures/minilm_reference_vectors.json was
generated with sentence-transformers before the switch (texts include a 1,800-token one, to pin
truncation, and an empty string). Loads the real model: opt-in with `pytest --real-model`.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from app import embeddings
from app.config import settings

pytestmark = pytest.mark.real_model

REFERENCE = json.loads(
    (Path(__file__).parent / "fixtures" / "minilm_reference_vectors.json").read_text(encoding="utf-8")
)


def test_reference_is_for_the_configured_model() -> None:
    assert REFERENCE["model"] == settings.embedding_model
    assert REFERENCE["revision"] == settings.embedding_model_revision
    assert REFERENCE["max_seq_length"] == settings.embedding_max_tokens


def test_onnx_vectors_match_the_pytorch_reference() -> None:
    got = np.array(embeddings.embed(REFERENCE["texts"]))
    want = np.array(REFERENCE["vectors"])
    assert got.shape == want.shape == (len(REFERENCE["texts"]), 384)
    # Per text, the same direction: cosine ~1. And the same numbers, within float noise.
    assert (got * want).sum(axis=1).min() > 0.99999
    assert np.abs(got - want).max() < 1e-5


def test_batching_does_not_change_vectors() -> None:
    # Padding differs with batch makeup; masked mean pooling must make that invisible.
    together = np.array(embeddings.embed(REFERENCE["texts"]))
    alone = np.array([embeddings.embed_one(text) for text in REFERENCE["texts"]])
    assert np.abs(together - alone).max() < 1e-5


def test_dimension_and_unit_length() -> None:
    assert embeddings.dimension() == settings.embedding_dimension == 384
    vector = np.array(embeddings.embed_one("How do I update my card?"))
    assert abs(np.linalg.norm(vector) - 1.0) < 1e-5
