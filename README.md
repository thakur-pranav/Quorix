# Quorix

**A multi-tenant support assistant that answers customer questions only from a company's own documentation, with citations and a confidence score, and turns the questions customers ask into ranked topics and concrete fixes.**

**Live demo: [quorix.byteforgelabs.tech](https://quorix.byteforgelabs.tech)**. Sign in with the read-only demo account:

| Email | `demo@quorix.local` |
| --- | --- |
| **Password** | `Rv2cV_cKdvHSy5PJ8-jPEg5d` |

It's indexed on GitHub's Billing docs and holds three months of customer questions. The API runs on a free tier that sleeps when idle, so the first request can take up to a minute while it wakes; the app shows a "waking up" screen meanwhile.

![A cited answer with its retrieval confidence and the passages it came from](assets/screenshots/ask.png)

---

## What it does

**For a company's customers: answers grounded in the docs.**
1. A company connects its knowledge: a website (crawled) or files (PDF, DOCX, TXT, Markdown).
2. A customer asks a question. Quorix retrieves the most relevant passages and answers **only from them**, citing each passage it used.
3. Every answer shows a **retrieval confidence** score. Below a measured threshold, Quorix doesn't call the LLM at all: it says the docs don't cover the question and shows the closest passages.

**For the company: what customers are stuck on.**
1. A batch job clusters every logged question into **topics** and follows each topic month to month (emerging, recurring, declining).
2. Topics are **ranked** by volume, growth, how poorly the docs answer them, and an LLM-rated severity.
3. The top topics become **recommendations**: a docs gap to fill, an FAQ to add, a product fix, or customers to follow up with. Each one comes with the customer questions behind it.
4. An **evaluation** page scores answer quality with an independent LLM judge.

| This period | Topics, ranked |
| --- | --- |
| ![Overview: conversations, questions, topics, unanswered rate, and charts over three months](assets/screenshots/overview.png) | ![Insights: topics ranked by priority, with trend, confidence and keywords](assets/screenshots/insights.png) |
| **A topic's history and evidence** | **Report and recommendations** |
| ![Topic detail: volume history across months, severity reason, the questions the docs answered worst](assets/screenshots/topic.png) | ![Report: executive summary and categorised recommendations](assets/screenshots/report.png) |

## Architecture

```mermaid
flowchart LR
    B[Browser] -->|HTTPS, session cookie| W["Next.js web app<br/>Vercel"]
    W -->|"signed JWT (org from the session)"| A["FastAPI API<br/>Render, Docker"]
    W --> M[("MongoDB Atlas<br/>users, login attempts")]
    A --> P[("Postgres + pgvector<br/>Neon")]
    A --> L["LLM<br/>Groq"]
    A -.->|crawl| S[Company docs site]
```

- **The browser only ever talks to the web app.** The Next.js server calls the API through one server-side client; the API isn't reachable from the browser's code, and in Docker Compose it isn't even published on a port.
- **One database for data and vectors.** Postgres with pgvector holds sources, chunks and their 384-dimension embeddings, conversations, topics and reports, so a chunk and its vector are written in the same transaction.
- **The embedding model runs inside the API** (all-MiniLM-L6-v2 on ONNX Runtime), so indexing and retrieval need no external embedding service.

## How it works

**Ingestion.**
- **Crawler:** breadth-first, restricted to the start page's section; respects `robots.txt` with a polite delay; an SSRF guard checks every URL and every redirect hop against private and internal addresses.
- **Cleaning:** HTML is stripped of navigation and link menus (blocks above 60% link text are dropped) and split by heading into chunks of up to 220 words, each keeping its heading path for citations.
- **Indexing:** exact duplicates are removed, then each chunk is embedded and stored with its vector.

**Answering.**
1. The question is embedded and the top 5 chunks are found by cosine similarity, filtered by organization.
2. **Confidence** is computed from the retrieval scores.
3. Below **0.45**, the API answers "not found in your docs" with the closest passages and makes no LLM call. Above it, the LLM gets the passages and a prompt that allows answering only from them, with numbered citations.
4. LLM output is treated as untrusted: it's parsed defensively and rendered as text, never as HTML, and if the LLM fails the user gets the passages instead of an error.

**Analytics.**
1. The whole window of questions (three months in the demo) is **clustered once**: UMAP reduces the embeddings to 5 dimensions, then HDBSCAN finds dense groups and leaves outliers as noise.
2. Each topic is then counted per month and compared with its own previous month.
3. Topics are named from their class-based TF-IDF keywords plus sample questions.
4. Each topic gets a **severity** from an anchored 5-level rubric.
5. **Priority** = 0.30·volume + 0.30·growth + 0.25·(1 − confidence) + 0.15·severity. Every term is normalised to [0, 1] first, and growth is capped at 300%, so one topic exploding from 1 to 30 questions can't take over the ranking.

## Security and multi-tenancy

- **The organization comes only from a verified JWT.** The web app signs a fresh 60-second HS256 token for every API call, checked for signature, issuer, audience and expiry; the API never reads a tenant from a header, query parameter or request body. Every SQL query is filtered by `organization_id`, and another organization's resource returns **404**, so ids can't be probed.
- **Accounts:** bcrypt password hashes, HTTP-only `SameSite=Lax` session cookies, and a login rate limit (5 failed attempts per 15 minutes, expired by a MongoDB TTL index).
- **Chat rate limits:** every answer can be an LLM call, so chat is limited to 20 questions per 10 minutes per user. On the shared demo account the limit is per visitor (user and IP), under a ceiling of 300 questions a day for the whole demo, so one script can't use up the LLM quota for everyone.
- **Validation everywhere:** Zod on every form and again in every server action (server actions are public endpoints); Pydantic on every API input, rejecting unknown fields.
- **No fallback secrets:** both apps refuse to start in production if a secret is missing or shorter than 32 characters.
- **Read-only demo:** the public demo organization can read and chat, but any write returns 403 from the API itself, not just a hidden button.

## Results (measured)

All numbers come from runs on GitHub's Billing docs: 92 pages, 548 chunks.

**Answer quality**: scored by an LLM judge from a different model family than the answering model (`qwen3.8-27b` judging `gpt-oss-120b`), on two question sets:

| Question set | Faithfulness | Answer relevance | Context relevance |
| --- | --- | --- | --- |
| **Customer-style**: 64 questions in a customer's own words, 4 from each of 16 docs topics | **0.87** | **0.90** | 0.41 |
| Passage-based: 60 questions, each written from one passage | 0.95 | 0.99 | 0.55 |

- **The customer-style set is the realistic one.** Passage-based questions reuse the docs' wording, which makes them easier. On customer phrasing, 13 of 64 answers scored 0.5 or less for faithfulness. The main failure is a question with a false premise ("can I set a budget per repo?"), where the model goes along with the premise instead of correcting it from the passages.
- **Context relevance** is a precision measure: most questions need one section, so 1 useful passage out of 5 scores 0.2.
- **Questions the docs don't cover** (15 per set): on the customer-style set, the confidence gate stopped 12 of 15 before any LLM call, and the 3 that got through were answered with faithfulness 0.93. On the passage-based set, faithfulness was 1.00.
- **The judge was checked by hand:** on 20 judged items, my own scores agreed with the judge's on 16 (within 0.25). Every disagreement was the judge scoring higher, mostly on context relevance, so treat these scores as upper bounds.

**Retrieval** (is the question's source in the top results?):

| Question set | hit@1 | hit@3 | hit@5 | hit@8 | MRR |
| --- | --- | --- | --- | --- | --- |
| **Customer-style**: all 677 answerable seeded questions; a hit is the exact docs article the question is about | 55% | 75% | **82%** | 86% | 0.66 (@5) |
| Passage-based: 60 questions; a hit is the source section | 58% | n/a | **82%** | 88% | 0.68 (@8) |

top_k = 5 was chosen over 3 and 8 by measuring all three: k = 8 added little answer relevance (0.98 → 1.00) for 60% more passages per prompt.

**Confidence threshold:** chosen on 752 labelled questions. At **0.45**, 10% of answerable questions are wrongly refused, against 26% at the earlier 0.51 picked from 30 hand-written questions. Off-topic questions that pass the threshold still meet the grounded prompt, which keeps their faithfulness high (1.00 and 0.93 on the two sets above).

**Topic discovery:** on 755 questions with planted trends, the topic planted to grow (5 → 15 → 40 questions a month) ranks **#1** in the latest month and is flagged **emerging**. The topic planted to fade was not caught (see Limitations).

**Memory**: the embedding model moved from PyTorch to ONNX Runtime with **identical vectors** (cosine 1.000000 on 470 texts, same top-5 results for every query; pinned by a test against reference vectors):

| Peak memory of the API process | PyTorch | ONNX Runtime |
| --- | --- | --- |
| Answering a question | 545 MB | **262 MB** |
| Indexing 470 chunks | 939 MB | **314 MB** |

That is what lets the API run on a 512 MB free instance, and the model now loads in about 1 second instead of about 15.

## Tech stack

| Layer | Technology |
| --- | --- |
| Web app | Next.js 16 (App Router, server actions), React 19, TypeScript (strict), Tailwind CSS 4, Recharts, Zod, Mongoose |
| API | Python 3.13, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic |
| Retrieval | all-MiniLM-L6-v2 on ONNX Runtime, Postgres + pgvector |
| Analytics | UMAP, HDBSCAN (scikit-learn), class-based TF-IDF |
| LLM | Groq (`openai/gpt-oss-120b` for answers, `qwen/qwen3.8-27b` as judge) |
| Testing | pytest (330 cases, SQLite and Postgres), Vitest, Playwright |
| Deploy | Vercel (web), Render via Docker (API), Neon (Postgres), MongoDB Atlas, GitHub Actions |

## Run it locally

**With Docker** (the whole stack: web app, API, Postgres, MongoDB):

```bash
cp .env.example .env        # fill in the secrets (32+ characters each)
docker compose up --build   # then open http://localhost:3000
```

By default (`LLM_PROVIDER=none`) chat works without any API key: it returns the most relevant passages instead of a generated answer. For generated answers, set `LLM_PROVIDER=groq` and `GROQ_API_KEY` in `.env`.

**For development:**

```bash
# API (from backend/)
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload            # http://localhost:8000/docs

# Web app (from frontend/), needs MongoDB running locally
corepack pnpm install
cp .env.example .env.local
corepack pnpm dev                        # http://localhost:3000
```

**Demo data:** `python -m scripts.index_site` crawls a docs site, `python -m scripts.seed_conversations` generates months of questions through the real retrieval code, and `python -m scripts.run_evaluation` scores answer quality.

## Testing and CI

- **Backend:** ruff lint and format checks, then 330 pytest cases, run twice in CI, once on SQLite and once on Postgres with pgvector, plus an embedding-parity test that loads the real model.
- **Web app:** lint, type checks, 49 unit tests (Vitest), and a production build.
- **End to end:** 9 Playwright tests run in a real browser against the full Docker Compose stack in CI (plus an opt-in test that crawls a real docs site). They cover sign-up, chat, every analytics page, the empty states, tenant isolation (another organization gets not-found for a real topic id) and the read-only demo. The same suite runs against the live site with `E2E_BASE_URL`.
- **Deploys:** the API deploys only after CI passes (Render Blueprint, `render.yaml`); the web app deploys on every push to `main`.

## Limitations and next steps

- **Topic purity is about 50%.** Billing topics overlap and MiniLM embeddings separate them only partly, which is why the planted fading topic wasn't detected. Next: a stronger embedding model (bge or e5) and a minimum absolute increase before a topic counts as "emerging".
- **The confidence threshold was tuned on synthetic questions.** Questions written from a passage score higher than real customer phrasing, so it should be re-measured on real logs.
- **Background work runs in the API process.** Crawls and analytics use FastAPI background tasks; at scale they belong in a job queue with workers.
- **Free-tier hosting:** the API sleeps after 15 minutes idle, and the first request afterwards waits for it to wake (42 s measured).

## Project layout

```
backend/    FastAPI app: ingest/ (crawler, chunker, pipeline), rag/ (retrieval + answers),
            analytics/ (clustering, trends, recommendations), routers/, scripts/, tests/
frontend/   Next.js app: app/ (pages), actions/ (server actions), components/, lib/ (API client,
            auth, validation), models/ (Mongoose), e2e/ (Playwright)
render.yaml        production API (Render Blueprint)
docker-compose.yml the full stack on one machine
```
