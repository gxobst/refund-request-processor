# AI Refund Request Processor - Manual Testing Guide

This guide provides end-to-end test scenarios designed to verify all capabilities of the LangGraph multi-agent refund processing system directly via the React Web UI at **`http://localhost:5173`** (the primary testing surface), with the FastAPI Swagger UI at **`http://127.0.0.1:8000/docs`** (or ReDoc at **`http://127.0.0.1:8000/redoc`**) and direct `curl` commands retained as secondary reference options.

---

## Prerequisites & Server Launch

1. **Seed Mock DynamoDB Orders Table**:
   Ensure dependencies are installed and the mock DynamoDB orders table is seeded:
   ```bash
   cd backend
   uv run python -m app.db.seed
   ```
2. **Start the FastAPI Backend Server**:
   Launch the backend server with auto-reload:
   ```bash
   cd backend
   uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
   ```
3. **Start the Vite React Frontend Server**:
   In a separate terminal, launch the frontend development server:
   ```bash
   cd frontend
   npm run dev
   ```
4. **Start Self-Hosted Langfuse Server (Optional for Live Multi-Agent Tracing)**:
   Launch the local Langfuse tracing service (PostgreSQL + Langfuse Web UI) via Docker Compose:
   ```bash
   docker compose -f docker-compose.langfuse.yml up -d
   ```
   - **Dashboard URL**: `http://localhost:3000`
   - **Default Admin Email**: `admin@example.com`
   - **Default Admin Password**: `Password123!456`
   - **Organization**: `Demo Org`
   - **Project**: `refund-processor` (`cmv4ipiu40006yehlz76ztpb1`)
   - **Direct Traces View**: `http://localhost:3000/project/cmv4ipiu40006yehlz76ztpb1/traces`
5. **Open Your Browser**:
   Navigate to:
   - **Web Application (Primary Testing Surface)**: `http://localhost:5173` (or port assigned by Vite)
   - **Langfuse Tracing Dashboard (Optional)**: `http://localhost:3000`
   - **Swagger UI (Secondary Reference)**: `http://127.0.0.1:8000/docs`
   - **ReDoc (Secondary Reference)**: `http://127.0.0.1:8000/redoc`
   - **OpenAPI 3.1.0 Specification**: `http://127.0.0.1:8000/openapi.json` or `http://127.0.0.1:8000/openapi.yaml`

> [!NOTE]
> **API Versioning & Route Aliases**:
> All REST endpoints are exposed with standard `/v1/...` prefixes (e.g., `/v1/refunds`, `/v1/health`, `/v1/policies`, `/v1/analytics/trends`, `/v1/refunds/export`) and backward-compatible root aliases (e.g., `/refunds`, `/health`). Both can be tested interchangeably in Swagger UI or via `curl`.

> [!TIP]
> **Authentication & Role-Based Access Control**:
> In the Web UI, use the role switcher (`data-testid="role-switcher"`) in the top navigation header to test operator tiers (`Agent ($100)`, `Supervisor ($500)`, `Senior Manager ($2,500)`). For API calls, provide standard OAuth2 JWT bearer tokens (`Authorization: Bearer <token>`) or development identity headers (`X-User-Role: agent | supervisor | senior_manager`, `X-User-Id: <user_id>`). In dev mode, the system seamlessly falls back without requiring an active AWS Cognito connection.

> [!TIP]
> **Real-Time Synchronization**:
> The Web UI maintains live synchronization via Server-Sent Events (SSE) and polling (`data-testid="polling-status"`). Status transitions, background worker completions, and evidence uploads reflect automatically across tabs and multiple open browser windows without requiring manual page reload.

---

### Reference Seed Orders Table

The mock DynamoDB database (`mock-orders`) is pre-populated with realistic e-commerce purchase scenarios used across the test cases:

| Order ID | Product Item | Purchase Date | Delivery Date | Amount | Delivery Status | Primary Test Mapping |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| `ORD-1001` | Ergonomic Office Chair | 2026-09-10 | 2026-09-12 | $250.00 | `delivered` | **TC-11**, **TC-12** (Damaged item, multimodal inspection) |
| `ORD-1002` | Noise-Cancelling Headphones | 2026-09-05 | 2026-09-08 | $500.00 | `delivered` | **TC-17** (Wrong item received, photo proof) |
| `ORD-1003` | Ultra-Wide Gaming Monitor | 2026-09-01 | 2026-09-04 | $750.00 | `delivered` | **TC-03**, **TC-19** (High-value damage, $500 limit escalation) |
| `ORD-1004` | Wireless Mechanical Keyboard | 2026-08-01 | 2026-08-05 | $150.00 | `delivered` | **TC-04** (Expired return window > 30 days) |
| `ORD-1005` | Standing Desk Converter | 2026-09-18 | `null` | $199.99 | `in_transit` | **TC-05** (Late delivery, FedEx carrier tool call) |
| `ORD-1006` | USB-C Multi-port Hub | 2026-09-15 | `null` | $45.00 | `cancelled` | Policy boundary (Cancelled shipment claim) |
| `ORD-1007` | Designer Wool Sweater | 2026-09-14 | 2026-09-16 | $200.00 | `delivered` | **TC-02**, **TC-19** (Clear-cut return, agent approval ≤ $100) |
| `ORD-1008` | Smart Fitness Watch | 2026-09-12 | 2026-09-14 | $99.00 | `delivered` | **TC-07**, **TC-16** (Clarification cycle, product mismatch) |
| `ORD-1009` | Wireless Earbuds | 2026-09-11 | 2026-09-13 | $60.00 | `delivered` | **TC-08**, **TC-09**, **TC-19** (Clarification exhaustion, supervisor override) |
| `ORD-1010` | Professional Mirrorless Camera | 2026-09-15 | 2026-09-18 | $450.00 | `delivered` | **TC-06** (High value ≥ $400, mandatory FedEx + Stripe dual tool audit) |
| `ORD-1015` | 4K OLED Gaming Monitor | 2026-09-15 | 2026-09-18 | $1,200.00 | `delivered` | **TC-15**, **TC-19** (High-value damage, supervisor proof request / $2,500 senior manager limit) |

---

## Summary Matrix of Test Scenarios

| Scenario # | Test Name | Key Mechanism Verified | Target Order | Expected Decision / Status |
| :---: | :--- | :--- | :--- | :---: |
| **TC-01** | System Health Check | Web UI health badge (`data-testid="system-health-badge"`) & latency | N/A | Connected / Healthy (HTTP 200) |
| **TC-02** | Clear-Cut Approval & Return Email | UI intake modal -> auto-approval in "Completed" tab + RMA email draft | `ORD-1007` | `auto_approve` / `completed` |
| **TC-03** | Max Order Amount Escalation & Damage Proof | Unproven damage pauses in "Awaiting Clarification" tab; drawer photo upload triggers auto-resumption to "Escalated" | `ORD-1003` | `awaiting_clarification` -> `escalate` / `escalated` |
| **TC-04** | Expired Return Window Denial | Date window violation (> 30 days) triggers denial in "Completed" tab + denial email without RMA | `ORD-1004` | `deny` / `completed` |
| **TC-05** | Single Tool Carrier Verification | Autonomous `query_carrier_tracking` tool execution displayed in drawer "Tool Execution Audit" card | `ORD-1005` | `auto_approve` / `completed` |
| **TC-06** | Mandatory Dual Tool Verification & Packaging Proof | Missing packaging proof pauses in "Awaiting Clarification"; upload resumes; drawer audit shows both FedEx & Stripe tools | `ORD-1010` | `awaiting_clarification` -> `auto_approve` / `completed` |
| **TC-07** | Clarification Loop Lifecycle | Low confidence (< 0.70) pause in "Awaiting Clarification"; customer clarification modal response resumes to auto-approve | `ORD-1008` | `awaiting_clarification` -> `auto_approve` |
| **TC-08** | Clarification Exhaustion to Escalation | Two consecutive vague responses advance cycles in "Awaiting Clarification", then escalate to "Escalated" tab | `ORD-1009` | `awaiting_clarification` (cycles 1 & 2) -> `escalate` / `escalated` |
| **TC-09** | Supervisor Manual Override | Role switch to `Supervisor ($500)` -> manual override modal on escalated claim -> immediate `completed` transition | `ORD-1009` | `approve` or `deny` / `completed` |
| **TC-10** | Multipart Damage Evidence Upload | Drawer "Upload Evidence" button (`data-testid="upload-evidence-button"`); instant card in `EvidenceGallery` & workflow resumption | Any active refund | HTTP 201 (`resume_refund_workflow` triggered) |
| **TC-11** | Multimodal Image Inspection | Chair damage claim pauses in "Awaiting Clarification"; photo upload via drawer resumes vision model to auto-approve | `ORD-1001` | `awaiting_clarification` -> `auto_approve` |
| **TC-12** | Initial Refund Creation with Attached Image | Upfront file attachment in `CreateRefundModal` bypasses clarification pause and directly auto-approves | `ORD-1001` | Direct `auto_approve` / `completed` |
| **TC-13** | Queue Listing, Tabs & Real-Time Search | Tab counts, real-time search input (`data-testid="queue-search-input"`), clear button (`Escape`), empty search state | N/A | Instant client-side filtering |
| **TC-14** | Input Validation Boundaries & Error Handling | Inline modal errors for blank/invalid fields, file picker rejections (> 5MB, non-images), and RFC 9457 Problem Details | N/A | Client rejection & HTTP 400, 404, 413, 422 |
| **TC-15** | Supervisor Proof Request from Escalation Queue | Dedicated high-value `ORD-1015` ($1,200.00); supervisor clicks "Request Proof" in drawer; transitions to `awaiting_clarification` | `ORD-1015` | `escalated` -> `awaiting_clarification` |
| **TC-16** | Product Mismatch Customer Clarification | Conflicting product description ("camera" vs watch) pauses in "Awaiting Clarification"; customer response resolves to approval | `ORD-1008` | `awaiting_clarification` -> `auto_approve` |
| **TC-17** | Wrong Item Photo Verification & Vision Inspection | Pauses without photos; drawer photo upload triggers vision agent (Outcome 1: auto-approve, 2: deny, 3: escalate) | `ORD-1002` | `awaiting_clarification` -> `auto_approve` / `deny` / `escalate` |
| **TC-18** | Amazon Cognito & OAuth2 JWT Auth & RBAC Fallback | Header auth badge (`data-testid="auth-status-badge"`), "Sign in with Cognito (Demo)", JWT claims inspection, dev fallback | N/A | Connected / Authenticated (HTTP 200 / 401) |
| **TC-19** | Role-Based Tiered Approval Limits & Multi-Tier Escalation | Header role switcher (`data-testid="role-switcher"`): Agent ($100), Supervisor ($500), Senior Manager ($2,500); 403 banners | `ORD-1009`, `ORD-1007`, `ORD-1003` | 200 OK within limits; 403 Forbidden on exceed |
| **TC-20** | Image Dimension Pre-Validation & Bounds Enforcement | File picker rejects images < 50x50 px or > 8192x8192 px via alert banner (`data-testid="evidence-dimension-error"`) | Any active refund | Client rejection / HTTP 400 Problem Details |
| **TC-21** | Antivirus & Malware S3 Evidence Quarantine | Clean photo displays green "Clean" badge; EICAR test string renders red "Infected" badge & blocked preview placeholder | Any active refund | `scan_status: "infected"` -> blocked preview / 403 |
| **TC-22** | Vision Prompts with Spatial Reasoning Guidance | Drawer evidence card displays aspect ratio and dimensions; backend prompt injects macro vs wide spatial guidance | `ORD-1001` / `ORD-1003` | Card aspect ratio displayed & spatial block in trace |
| **TC-23** | Row Selection & Curated Queue Export | Row checkboxes (`data-testid="row-select-checkbox-<id>"`), counter badge, select-all, CSV/JSON export, custom modal | N/A | Instant client-side download |
| **TC-24** | Scheduled Automated Queue Export Jobs & Email Delivery | `ScheduledExportsModal`, cron expression (`0 9 * * *`), status filter, recipients, ad-hoc test delivery trigger | N/A | Schedule registered & test delivery sent |
| **TC-25** | Operational Analytics & Longitudinal Trends | "Analytics" button (`data-testid="analytics-button"`), KPI cards, 30-day trend chart, policy violation chart, CSV download | N/A | Interactive analytics dashboard |
| **TC-26** | Policy Rules Inspection & Dynamic Schema Management | "Policy Rules" button (`data-testid="policy-rules-button"`), 5 category cards, JSON copy/export, candidate rule validator | N/A | Policy inspection & validation |
| **TC-27** | Real-Time Server-Sent Events (SSE) Stream | Live connection badge (`data-testid="polling-status"`), multi-window live updates without manual page reload | N/A | Instant cross-window queue synchronization |
| **TC-28** | UI Error Presentations & RFC 9457 Problem Details | Inline modal alerts, role limit alert banners, dimension errors, and RFC 9457 Problem Details envelopes | N/A | Standardized error presentations & envelopes |
| **TC-29** | Self-Hosted Langfuse Multi-Agent Observability & Trace Inspection | Web UI dashboard (`http://localhost:3000`), session IDs (`session_id = refund_id`), multi-agent spans, tool telemetry | Any active refund | Trace ingested with multi-agent spans & metadata |

---

## Detailed Test Cases

### TC-01: System Health & Connectivity Check
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `GET /v1/health` (or `GET /health`)
- **Goal**: Confirm frontend connectivity, backend service availability, and DynamoDB database health via the top navigation header.

#### Primary Web UI Steps
1. Open your browser and navigate to the Web UI at **`http://localhost:5173`**.
2. In the top navigation header (`Header.tsx`), locate the system health badge (`data-testid="system-health-badge"`).
3. Verify that the badge renders an active green indicator dot and displays `System Healthy` (or connected status).
4. Verify that the badge displays measured backend ping/latency in milliseconds (e.g., `< 50ms` or dynamic millisecond latency).
5. Hover over or click the badge to confirm that the tooltip/popover displays `DynamoDB: Connected` and the active service timestamp.

#### Secondary API Reference (`curl`)
- **Endpoint**: `GET http://127.0.0.1:8000/v1/health`
- **Execution**:
  ```bash
  curl -s "http://127.0.0.1:8000/v1/health"
  ```
- **Expected Status**: `200 OK`
- **Expected Output**:
  ```json
  {
    "status": "healthy",
    "timestamp": "2026-09-25T...",
    "dynamodb": "connected"
  }
  ```

---

### TC-02: Clear-Cut Policy Approval & Return Email Generation
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` $\rightarrow$ `GET /v1/refunds/{refund_id}`
- **Goal**: Verify fast deterministic policy approval for a standard low-value return (`ORD-1007`, Designer Wool Sweater, $200.00), observing automated status transitions and generated approval email with RMA number in the detail drawer.

#### Primary Web UI Steps
1. **Open Intake Modal**:
   - In the top header or toolbar, click the **New Refund Request** button (`data-testid="new-refund-button"`).
   - The `CreateRefundModal` opens.
2. **Fill Out Refund Form**:
   - In the Order ID input (`data-testid="create-order-id-input"`), enter: `ORD-1007`.
   - In the Customer Request textarea (`data-testid="customer-request-textarea"`), enter:
     `"I changed my mind about this sweater. It is brand new and unopened in original packaging, I just do not need it anymore."`
   - Leave the file attachment input empty.
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
3. **Locate Ticket in Completed Tab**:
   - The modal closes and the table updates.
   - In `RefundQueueTable`, click the **Completed** status tab.
   - Locate the row for `ORD-1007`.
   - Verify that the row displays Status badge `Completed` (`data-testid="status-badge"`) and Decision badge `Approved` (`data-testid="decision-badge"`).
4. **Open Detail Drawer**:
   - Click the `ORD-1007` row to open `RefundDetailDrawer`.
   - In the drawer overview, confirm category `changed_mind`, policy status `pass`, and confidence score `>= 0.80`.
5. **Inspect Customer Email Draft**:
   - In the drawer tabs/sections, click the **Customer Email Draft** tab (`data-testid="section-email-previews"` / `data-testid="email-draft-container"`).
   - In the preview (`data-testid="email-draft-preview"`), verify the generated approval email text includes:
     - Formal customer greeting referencing order `ORD-1007` (Designer Wool Sweater).
     - Approved decision confirmation.
     - Unique RMA number (e.g. `RMA-1007-...`).
     - Explicit 14-day return window deadline.
     - Clear packaging and mailing return instructions.
   - Click **Copy Draft** (`data-testid="copy-email-draft-button"`) to verify clipboard integration.

#### Secondary CLI Alternative (`curl`) Reference
1. **Submit Intake**:
   ```bash
   curl -X POST "http://127.0.0.1:8000/v1/refunds" \
     -H "Content-Type: application/json" \
     -d '{
       "order_id": "ORD-1007",
       "customer_request_text": "I changed my mind about this sweater. It is brand new and unopened in original packaging, I just do not need it anymore."
     }'
   ```
   *Expected Status*: `202 Accepted` returning `{"refund_id": "ref_...", "status": "pending"}`.
2. **Query Refund**:
   ```bash
   curl "http://127.0.0.1:8000/v1/refunds/<refund_id>"
   ```
   *Expected Status*: `200 OK` with `status: "completed"`, `decision: "auto_approve"`, and populated `approval_email_text`.

---

### TC-03: Max Order Amount Threshold Escalation & Mandatory Photo Collection
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` $\rightarrow$ `POST /v1/refunds/{refund_id}/evidence` $\rightarrow$ `GET /v1/refunds/{refund_id}`
- **Goal**: Validate the two-stage evaluation sequence for high-value damage claims (`ORD-1003`, $750.00 Ultra-Wide Gaming Monitor, exceeding the $500.00 damage threshold). Without photos, the claim pauses in `awaiting_clarification` to collect evidence; uploading photos via the drawer automatically resumes workflow execution and routes to `escalated` with `failed_rules: ["max_order_amount"]` and the photo displayed in `EvidenceGallery`.

#### Primary Web UI Steps
1. **Submit Damage Claim Without Photos (Stage 1 Intake)**:
   - Click **New Refund Request** (`data-testid="new-refund-button"`).
   - Enter `Order ID`: `ORD-1003`.
   - Enter `Customer Request`: `"The gaming monitor arrived with a completely shattered display panel and cracked stand."`.
   - Leave file attachments empty.
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
2. **Verify Stage 1 Proof Pause in Awaiting Clarification Tab**:
   - In `RefundQueueTable`, switch to the **Awaiting Clarification** tab.
   - Locate the row for `ORD-1003`.
   - Click the row to open `RefundDetailDrawer`.
   - In the drawer overview, confirm:
     - Status badge shows `Awaiting Clarification` (`status: "awaiting_clarification"`).
     - Decision badge is `Pending Review` / `null`.
     - Policy diagnostics list `failed_rules: ["physical_damage_verification"]`.
   - In the **Customer Email Draft** tab, verify the inquiry draft requesting photos of the damaged merchandise and outer packaging.
3. **Upload Damage Photo via Drawer Action**:
   - In `RefundDetailDrawer`, locate and click the **Upload Evidence** button (`data-testid="upload-evidence-button"`).
   - In the file selector, choose a valid image depicting the cracked monitor (`damaged_monitor.png`, JPEG/PNG/WebP $\le$ 5MB).
   - Observe upload progress and instant card appearance in `EvidenceGallery` (`data-testid="evidence-card"`).
   - Verify the card displays the filename, extracted dimensions (e.g. `1200 x 900`), and a green "Clean" security scan badge (`data-testid="evidence-scan-badge-clean"`).
4. **Verify Stage 2 Resumption to Escalated Queue**:
   - Uploading evidence automatically triggers background workflow resumption (`resume_refund_workflow`) without needing a manual text clarify call.
   - Within 2–3 seconds, verify the ticket automatically disappears from "Awaiting Clarification" and appears under the **Escalated** tab.
   - Open `RefundDetailDrawer` for `ORD-1003` under the **Escalated** tab:
     - Status badge shows `Escalated` (`decision: "escalate"`).
     - Policy diagnostics list `failed_rules: ["max_order_amount"]`.
     - Reasoning states: `"Order amount ($750.0) exceeds maximum threshold ($500.0); requires supervisor escalation."`.
     - `EvidenceGallery` displays the uploaded damage photo intact for supervisor inspection.

#### Secondary CLI Alternative (`curl`) Reference
1. **Intake**:
   ```bash
   curl -X POST "http://127.0.0.1:8000/v1/refunds" \
     -H "Content-Type: application/json" \
     -d '{
       "order_id": "ORD-1003",
       "customer_request_text": "The gaming monitor arrived with a completely shattered display panel and cracked stand."
     }'
   ```
2. **Verify Pause**: `GET /v1/refunds/<refund_id>` returns `status: "awaiting_clarification"`, `failed_rules: ["physical_damage_verification"]`.
3. **Upload Photo**:
   ```bash
   curl -X POST "http://127.0.0.1:8000/v1/refunds/<refund_id>/evidence" \
     -F "file=@damaged_monitor.png;type=image/png"
   ```
4. **Verify Escalation**: `GET /v1/refunds/<refund_id>` returns `status: "escalated"`, `failed_rules: ["max_order_amount"]`.

---

### TC-04: Expired Return Window Denial & Customer Denial Email
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` $\rightarrow$ `GET /v1/refunds/{refund_id}`
- **Goal**: Confirm that return requests filed beyond the policy window (`ORD-1004` purchased in August, > 30 days ago) are denied (`decision: "deny"`, `status: "completed"`) and generate an empathetic denial email without an RMA number.

#### Primary Web UI Steps
1. **Submit Expired Return Request**:
   - Click **New Refund Request** (`data-testid="new-refund-button"`).
   - Enter `Order ID`: `ORD-1004`.
   - Enter `Customer Request`: `"I purchased this wireless mechanical keyboard in August, but I no longer need it. It is unopened and I would like to return it."`.
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
2. **Locate Ticket in Completed Tab**:
   - In `RefundQueueTable`, navigate to the **Completed** tab.
   - Locate the row for `ORD-1004`.
   - Verify Status badge displays `Completed` and Decision badge displays `Denied` (`data-testid="decision-badge"`).
3. **Inspect Drawer Policy Checks**:
   - Click the row to open `RefundDetailDrawer`.
   - Under Policy Checks, verify `policy_status: "fail"` with failed rule `refund_window_days`.
   - Verify reasoning states that the return window of 30 days was exceeded.
4. **Inspect Customer Email Draft**:
   - Click the **Customer Email Draft** tab in the drawer.
   - Verify the generated denial email:
     - Includes customer greeting referencing order `ORD-1004`.
     - Explains politely that the request falls outside the return policy window.
     - Includes customer support contact information.
     - Contains strictly **NO RMA number** or return shipping instructions.

#### Secondary CLI Alternative (`curl`) Reference
```bash
curl -X POST "http://127.0.0.1:8000/v1/refunds" \
  -H "Content-Type: application/json" \
  -d '{
    "order_id": "ORD-1004",
    "customer_request_text": "I purchased this wireless mechanical keyboard in August, but I no longer need it. It is unopened and I would like to return it."
  }'
```
Querying `GET /v1/refunds/<refund_id>` returns `status: "completed"`, `decision: "deny"`, `failed_rules: ["refund_window_days"]`.

---

### TC-05: Carrier Logistics Verification via Autonomous Tool Calling
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` $\rightarrow$ `GET /v1/refunds/{refund_id}`
- **Goal**: Verify autonomous tool calling where the Policy Checker invokes `query_carrier_tracking` for order `ORD-1005` (`in_transit`) to inspect FedEx tracking `TRK-1005`, visible in the drawer "Tool Execution Audit" card.

#### Primary Web UI Steps
1. **Submit Late Delivery Request**:
   - Click **New Refund Request** (`data-testid="new-refund-button"`).
   - Enter `Order ID`: `ORD-1005`.
   - Enter `Customer Request`: `"My standing desk converter was supposed to arrive last week but the package is still delayed in transit."`.
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
2. **Locate Ticket in Completed Tab**:
   - In `RefundQueueTable`, switch to the **Completed** tab.
   - Locate the row for `ORD-1005`.
   - Verify Status badge `Completed` and Decision badge `Approved` (`auto_approve`).
3. **Inspect Tool Execution Audit Card**:
   - Click the row to open `RefundDetailDrawer`.
   - Scroll down to the **Tool Execution Audit** section (`data-testid="tool-audit-list-container"`).
   - Locate the tool call card (`data-testid="tool-call-card"`) with carrier tool badge (`data-testid="tool-badge-carrier"`):
     - **Tool Name**: `query_carrier_tracking`
     - **Tool Input**: `{"tracking_number": "TRK-1005"}`
     - **Tool Output**: Carrier transit status `in_transit`, tracking events demonstrating delivery delay beyond SLA, and carrier timestamps.
     - **Execution Duration**: Badge displays tool latency (e.g. `12ms`, `data-testid="tool-duration-badge"`).
   - In Decision Reasoning, verify reasoning references carrier tracking findings confirming the transit delay.

#### Secondary CLI Alternative (`curl`) Reference
```bash
curl -X POST "http://127.0.0.1:8000/v1/refunds" \
  -H "Content-Type: application/json" \
  -d '{
    "order_id": "ORD-1005",
    "customer_request_text": "My standing desk converter was supposed to arrive last week but the package is still delayed in transit."
  }'
```
Querying `GET /v1/refunds/<refund_id>` returns `tool_calls` containing `query_carrier_tracking` with input `TRK-1005`.

---

### TC-06: Mandatory Dual Tool Verification & Packaging Proof for High-Value Orders
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` $\rightarrow$ `POST /v1/refunds/{refund_id}/evidence` $\rightarrow$ `GET /v1/refunds/{refund_id}`
- **Goal**: High-value missing item claims (`ORD-1010`, $450.00 Professional Mirrorless Camera $\ge$ $400.00) mandate initial packaging proof collection (Task 112) followed by autonomous dual-tool execution of BOTH `query_carrier_tracking` and `query_payment_transaction` (Task 103), displayed in the drawer tool audit card.

#### Primary Web UI Steps
1. **Submit Missing Item Request Without Packaging Photos**:
   - Click **New Refund Request** (`data-testid="new-refund-button"`).
   - Enter `Order ID`: `ORD-1010`.
   - Enter `Customer Request`: `"I received my shipment for order ORD-1010, but the mirrorless camera was missing from the package box. Only the camera strap and user manual were inside."`.
   - Leave file attachments empty.
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
2. **Verify Packaging Proof Pause in Awaiting Clarification Tab**:
   - In `RefundQueueTable`, switch to the **Awaiting Clarification** tab.
   - Locate the row for `ORD-1010`.
   - Open `RefundDetailDrawer` and verify:
     - Status badge shows `Awaiting Clarification`.
     - Policy checks list `failed_rules: ["missing_item_packaging_verification"]`.
     - Customer Email Draft tab requests photos of the exterior shipping carton and interior packing materials.
3. **Upload Packaging Photo via Drawer**:
   - In `RefundDetailDrawer`, click the **Upload Evidence** button (`data-testid="upload-evidence-button"`).
   - Select a photo of the empty shipping box (`empty_box.jpg`, $\le$ 5MB).
   - Verify upload completes and card appears in `EvidenceGallery` with clean scan badge.
   - Background workflow automatically resumes (`resume_refund_workflow`).
4. **Verify Auto-Approval and Inspect Dual Tool Audit Card**:
   - Within 3–4 seconds, ticket transitions to the **Completed** tab with Decision badge `Approved` (`auto_approve`).
   - Open `RefundDetailDrawer` and inspect the **Tool Execution Audit** section (`data-testid="tool-audit-list-container"`):
     - **Tool 1** (`data-testid="tool-badge-carrier"`): `query_carrier_tracking` (`tracking_number: "TRK-1010"`) verifying delivered status and package weight.
     - **Tool 2** (`data-testid="tool-badge-payment"`): `query_payment_transaction` (`order_id: "ORD-1010"`) verifying settled charge $450.00, `charge_status: "succeeded"`, dispute status `none`.
     - Confirm both cards display timestamps and execution durations.
   - In the **Customer Email Draft** tab, verify generated RMA `RMA-1010-...` and replacement/refund instructions.

#### Secondary CLI Alternative (`curl`) Reference
1. **Intake**: `POST /v1/refunds` with `order_id: "ORD-1010"`.
2. **Verify Pause**: `GET /v1/refunds/<id>` returns `failed_rules: ["missing_item_packaging_verification"]`.
3. **Upload Proof**: `POST /v1/refunds/<id>/evidence` with `empty_box.jpg`.
4. **Verify Completion**: `GET /v1/refunds/<id>` returns `status: "completed"`, `decision: "auto_approve"` with both `query_carrier_tracking` and `query_payment_transaction` in `tool_calls`.

---

### TC-07: Low-Confidence Pause & Customer Clarification Lifecycle
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` $\rightarrow$ `POST /v1/refunds/{id}/clarify` $\rightarrow$ `GET /v1/refunds/{id}`
- **Goal**: Ambiguous customer requests trigger low classifier confidence (< 0.70), pause under the "Awaiting Clarification" tab, display Cycle 1 prompt in history, and resume to auto-approval upon submitting customer clarification.

#### Primary Web UI Steps
1. **Submit Vague Refund Request**:
   - Click **New Refund Request** (`data-testid="new-refund-button"`).
   - Enter `Order ID`: `ORD-1008`.
   - Enter `Customer Request`: `"I got something in the mail. It is ok I guess but not sure about it or maybe something else."`.
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
2. **Verify Low-Confidence Pause in Awaiting Clarification Tab**:
   - In `RefundQueueTable`, switch to the **Awaiting Clarification** tab.
   - Locate the row for `ORD-1008`. Click to open `RefundDetailDrawer`.
   - Confirm status badge displays `Awaiting Clarification` and confidence score is `< 0.70` (e.g. `0.52`).
   - In **Customer Email Draft** tab, confirm polite inquiry email asking for specific return reasons.
   - In **Clarification History** viewer (`data-testid="clarification-timeline-container"`), confirm Cycle 1 turn item displaying prompt inquiry.
3. **Submit Customer Clarification via Drawer Action**:
   - In drawer action section, click **Submit Clarification** (`data-testid="drawer-clarify-button"`).
   - The `CustomerClarificationModal` opens.
   - In `clarification-response-textarea`, enter:
     `"The watch is in perfect unopened condition, but I decided I prefer an analog watch instead. I want to return it."`
   - Click **Submit Response** (`data-testid="clarification-submit-button"`).
4. **Verify Workflow Resumption to Completed Tab**:
   - Modal closes; workflow resumes in background.
   - Within 2–3 seconds, ticket moves to the **Completed** tab with Decision badge `Approved` (`auto_approve`).
   - Open `RefundDetailDrawer`: verify high confidence score (`>= 0.85`), category `changed_mind`, and approved email draft with RMA code `RMA-1008-...`.

#### Secondary CLI Alternative (`curl`) Reference
1. **Intake**: `POST /v1/refunds` with vague text.
2. **Verify Pause**: `GET /v1/refunds/<id>` returns `status: "awaiting_clarification"`, `confidence_score: 0.52`.
3. **Clarify**:
   ```bash
   curl -X POST "http://127.0.0.1:8000/v1/refunds/<id>/clarify" \
     -H "Content-Type: application/json" \
     -d '{"response_text": "The watch is in perfect unopened condition, but I decided I prefer an analog watch instead. I want to return it."}'
   ```
4. **Verify Approval**: `GET /v1/refunds/<id>` returns `status: "completed"`, `decision: "auto_approve"`.

---

### TC-08: Clarification Exhaustion to Human Escalation
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` $\rightarrow$ `POST /v1/refunds/{id}/clarify` (Turn 2) $\rightarrow$ `POST /v1/refunds/{id}/clarify` (Turn 3) $\rightarrow$ `GET /v1/refunds/{id}`
- **Goal**: Validate that two consecutive unhelpful clarification responses advance through cycles under "Awaiting Clarification" and automatically escalate to the "Escalated" tab upon exhausting allowed attempts (`clarification_count >= 2`).

#### Primary Web UI Steps
1. **Submit Initial Vague Request (Turn 1)**:
   - Click **New Refund Request** (`data-testid="new-refund-button"`).
   - Enter `Order ID`: `ORD-1009`.
   - Enter `Customer Request`: `"I am unsure what happened, low confidence description of wireless earbuds for order ORD-1009."`.
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
2. **Verify Cycle 1 Pause**:
   - In `RefundQueueTable`, click the **Awaiting Clarification** tab.
   - Locate `ORD-1009` and open `RefundDetailDrawer`. Confirm status `Awaiting Clarification`, Cycle 1 inquiry prompt.
3. **Submit 1st Vague Clarification (Turn 2 - Advances to Cycle 2)**:
   - In drawer, click **Submit Clarification** (`data-testid="drawer-clarify-button"`).
   - Enter response: `"Still unsure about what happened, low confidence details."`.
   - Click **Submit Response** (`data-testid="clarification-submit-button"`).
   - Wait 2–3 seconds: ticket remains in **Awaiting Clarification** tab (customer receives second attempt).
   - Open drawer: verify `clarification_count: 2`. `ClarificationHistoryViewer` displays Cycle 1 response and Cycle 2 prompt (`data-testid="clarification-turn-item"`).
4. **Submit 2nd Vague Clarification (Turn 3 - Exhausts Cycles)**:
   - Click **Submit Clarification** again.
   - Enter response: `"Still unsure and low confidence description."`.
   - Click **Submit Response**.
5. **Verify Final Escalation to Escalated Tab**:
   - Within 2–3 seconds, ticket automatically disappears from "Awaiting Clarification" and appears under the **Escalated** tab.
   - Open `RefundDetailDrawer` for `ORD-1009`:
     - Status badge shows `Escalated` (`decision: "escalate"`).
     - `ClarificationHistoryViewer` displays 2 completed cycles.
     - Reasoning explicitly cites exhaustion: `"Confidence score 0.30 below threshold (0.70) after reaching maximum clarification cycles (2). Escalating to human review queue."`.
   - *(Keep this ticket escalated for TC-09)*.

#### Secondary CLI Alternative (`curl`) Reference
- Submit initial request, then execute 2 consecutive `POST /v1/refunds/<id>/clarify` calls with vague text. Final `GET /v1/refunds/<id>` confirms `status: "escalated"`, `decision: "escalate"`.

---

### TC-09: Supervisor Manual Decision Override
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds/{refund_id}/override`
- **Goal**: Confirm a human operator / supervisor can switch roles in the header, inspect an escalated refund (from TC-08), submit an override decision (`approve` or `deny`), and verify immediate transition to `completed` with supervisor attribution in the drawer.

#### Primary Web UI Steps
1. **Switch Active Role to Supervisor**:
   - In the top navigation header, locate the role switcher dropdown (`data-testid="role-switcher"`).
   - Select **`Supervisor ($500)`**.
2. **Locate Escalated Ticket**:
   - In `RefundQueueTable`, navigate to the **Escalated** tab.
   - Locate the escalated ticket from TC-08 (`ORD-1009`).
   - Click the row to open `RefundDetailDrawer`.
3. **Open Manual Override Modal**:
   - In the drawer actions section, click the **Manual Override** button (`data-testid="override-action-button"`).
   - The `ManualOverrideModal` opens.
4. **Submit Override Decision**:
   - **Option A (Approval)**:
     - Select the **Approve** radio option (`data-testid="decision-choice-approve"`).
     - In the justification textarea (`data-testid="override-justification-textarea"`), enter:
       `"Customer is a verified loyalty club member; courtesy approval granted."`
   - **Option B (Denial)**:
     - Select the **Deny** radio option (`data-testid="decision-choice-deny"`).
     - Enter justification: `"Customer repeatedly failed to provide valid clarification details."`
   - Click **Submit Override** (`data-testid="override-submit-button"`).
5. **Verify Immediate Transition & Drawer Attribution**:
   - The modal closes and the ticket immediately moves from "Escalated" to the **Completed** tab.
   - Open `RefundDetailDrawer` for the completed ticket:
     - Status badge displays `Completed`. Decision badge displays `Approved` (or `Denied`).
     - Supervisor override banner (`data-testid="supervisor-override-banner"`) displays `overridden_by: "supervisor"`, override reason, and timestamp.
     - In **Customer Email Draft** tab, verify updated email draft corresponding to the supervisor's decision.

#### Secondary CLI Alternative (`curl`) Reference
```bash
curl -X POST "http://127.0.0.1:8000/v1/refunds/<escalated_refund_id>/override" \
  -H "Content-Type: application/json" \
  -H "X-User-Role: supervisor" \
  -d '{
    "override_decision": "approve",
    "override_reason": "Customer is a verified loyalty club member; courtesy approval granted."
  }'
```
Expected Status: `200 OK` returning `status: "completed"`, `overridden_by: "supervisor"`.

---

### TC-10: Direct Evidence Upload via Drawer Action
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds/{refund_id}/evidence`
- **Goal**: Verify direct evidence file upload using the drawer "Upload Evidence" button (`data-testid="upload-evidence-button"`). Confirms client-side dimension validation, upload progress, instant card appearance in `EvidenceGallery`, and automatic background workflow resumption for paused claims.

#### Primary Web UI Steps
1. **Open Drawer for Active Claim**:
   - In `RefundQueueTable`, locate any active refund in `awaiting_clarification` (e.g. from TC-03 or TC-11) and click the row to open `RefundDetailDrawer`.
2. **Trigger Evidence Upload**:
   - In the drawer actions bar or evidence section, click the **Upload Evidence** button (`data-testid="upload-evidence-button"`).
3. **Select Valid Image File**:
   - In the file selector, choose a valid image file (`sample_crack.png`, JPEG/PNG/WebP $\le$ 5MB).
   - Observe client-side resolution checking and upload progress bar.
4. **Inspect Evidence Gallery Card**:
   - Confirm instant appearance of the new card in `EvidenceGallery` (`data-testid="evidence-card"`):
     - Displays filename (`sample_crack.png`).
     - Displays extracted dimensions (e.g. `1200 x 900`).
     - Displays green "Clean" security scan badge (`data-testid="evidence-scan-badge-clean"`).
5. **Verify Automatic Workflow Resumption**:
   - Confirm that uploading evidence automatically schedules background workflow resumption (`resume_refund_workflow`), advancing the paused claim without needing a manual text `/clarify` submission.

#### Secondary CLI Alternative (`curl`) Reference
```bash
curl -X POST "http://127.0.0.1:8000/v1/refunds/<refund_id>/evidence" \
  -F "file=@sample_crack.png;type=image/png"
```
Expected Status: `201 Created` returning `evidence` array with `evidence_id`, `width`, `height`, and `scan_status: "clean"`.

---

### TC-11: Multimodal Vision Inspection of Customer Damage Photo
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` $\rightarrow$ `POST /v1/refunds/{refund_id}/evidence` $\rightarrow$ `GET /v1/refunds/{refund_id}`
- **Goal**: When a claim is categorized as `damaged`, verify that automated approval without evidence is blocked in "Awaiting Clarification". Uploading a damage photo via the drawer resumes Bedrock vision inspection, transitioning to `completed` (`auto_approve`) with reasoning citing verified damage.

#### Primary Web UI Steps
1. **Submit Damaged Claim Without Photos**:
   - Click **New Refund Request** (`data-testid="new-refund-button"`).
   - Enter `Order ID`: `ORD-1001`.
   - Enter `Customer Request`: `"The chair arrived broken with cracked plastic framing."`.
   - Submit without attachments.
2. **Verify Clarification Pause**:
   - In `RefundQueueTable`, click the **Awaiting Clarification** tab.
   - Locate `ORD-1001` and open `RefundDetailDrawer`.
   - Verify status badge `Awaiting Clarification`, failed rule `physical_damage_verification`, and customer inquiry draft requesting photos.
3. **Upload Damage Photo via Drawer**:
   - In `RefundDetailDrawer`, click **Upload Evidence** (`data-testid="upload-evidence-button"`).
   - Select a photo depicting the broken chair armrest (`damaged_chair.png`, $\le$ 5MB).
   - Card appears in `EvidenceGallery`.
4. **Verify Vision Resumption & Auto-Approval**:
   - Background workflow resumes and invokes the Bedrock multimodal vision model.
   - Within 3–4 seconds, ticket transitions to the **Completed** tab with Decision badge `Approved` (`auto_approve`).
   - Open drawer:
     - Verify reasoning explicitly confirms physical damage verified from uploaded evidence (e.g. `"Physical damage observed in uploaded evidence matching customer claim; policy rules satisfied."`).
     - In Customer Email Draft tab, verify RMA number `RMA-1001-...` and return instructions.

#### Secondary CLI Alternative (`curl`) Reference
- Submit `POST /v1/refunds`, verify pause at `GET /v1/refunds/<id>`, upload via `POST /v1/refunds/<id>/evidence`, verify auto-approval at `GET /v1/refunds/<id>`.

---

### TC-12: Initial Refund Request with Upfront Image Evidence Attachment
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` (multipart `POST`)
- **Goal**: Verify that customers can attach image evidence directly upon initial refund creation in `CreateRefundModal`, bypassing the `awaiting_clarification` pause and directly approving on the first pass.

#### Primary Web UI Steps
1. **Open Intake Modal**:
   - In the header, click **New Refund Request** (`data-testid="new-refund-button"`).
2. **Fill Form and Attach Evidence**:
   - In `CreateRefundModal`, enter `Order ID`: `ORD-1001`.
   - Enter `Customer Request`: `"Chair armrest arrived snapped in half during transit."`.
   - In the modal file dropzone/picker (`data-testid="file-picker-input"` / `data-testid="file-dropzone"`), attach `damage_proof.jpg` (valid JPEG $\le$ 5MB).
   - Confirm selected file badge displays filename and size (`data-testid="selected-file-badge"`).
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
3. **Verify Direct Auto-Approval**:
   - Modal closes. In `RefundQueueTable`, check the **Completed** tab.
   - Confirm the ticket goes directly to `Completed` (`auto_approve`) without ever pausing in "Awaiting Clarification".
4. **Inspect Drawer Evidence Card & Email Draft**:
   - Open `RefundDetailDrawer` for `ORD-1001`:
     - Evidence card is populated immediately in `EvidenceGallery` (`data-testid="evidence-card"`) with dimensions and clean scan badge.
     - Reasoning confirms physical damage verified from initial attached photo with spatial reasoning guidance.
     - Customer Email Draft tab displays approval email with RMA `RMA-1001-...`.

#### Secondary CLI Alternative (`curl`) Reference
```bash
curl -X POST "http://127.0.0.1:8000/v1/refunds" \
  -F "order_id=ORD-1001" \
  -F "customer_request_text=Chair armrest arrived snapped in half during transit." \
  -F "file=@damage_proof.jpg;type=image/jpeg"
```
Expected Status: `202 Accepted`. Subsequent `GET /v1/refunds/<id>` confirms immediate `completed` / `auto_approve`.

---

### TC-13: Refund Queue Listing & Real-Time Search
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `GET /v1/refunds`
- **Goal**: Verify status tab navigation with item count badges, real-time instant queue filtering via the search input (`data-testid="queue-search-input"`), clear button (`data-testid="clear-search-button"`), `Escape` key reset, and search empty state.

#### Primary Web UI Steps
1. **Test Status Tabs & Count Badges**:
   - In `RefundQueueTable`, click through the tab bar: **All**, **Pending**, **Awaiting Clarification**, **Escalated**, **Completed**.
   - Verify that each tab displays a count badge matching the number of tickets in that category.
   - Confirm table rows immediately filter to tickets matching the selected status.
2. **Test Real-Time Search Filtering**:
   - In the search bar (`data-testid="queue-search-input"`), type `ORD-1001`.
   - Verify table immediately filters to display only rows matching `ORD-1001`.
   - Type a refund ID prefix (e.g. `ref_`). Confirm matching refund IDs remain visible.
   - Type customer text keywords (e.g. `"shattered"` or `"sweater"`). Confirm search matches across customer request text.
   - Observe the search match counter (`data-testid="search-match-counter"`).
3. **Test Search Clear & Keyboard Shortcuts**:
   - Click the clear search button (`data-testid="clear-search-button"`): input clears and all tab rows reappear immediately.
   - Type a query again, then press the `Escape` key: verify the search input clears instantly.
4. **Test Search Empty State**:
   - Type a non-matching query (e.g. `NONEXISTENT-ORDER-XYZ`).
   - Verify table displays empty search state (`data-testid="search-empty-state"`) with clear messaging and a "Clear search" button (`data-testid="search-empty-clear-button"`).

#### Secondary API Reference (`curl`)
- `GET http://127.0.0.1:8000/v1/refunds?status=completed&limit=10`
- `GET http://127.0.0.1:8000/v1/refunds?status=escalated`

---

### TC-14: Validation Boundaries & Error Handling
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: RFC 9457 Problem Details across all API endpoints
- **Goal**: Confirm browser UI validation boundaries (inline form errors, file picker rejections) alongside complete backend RFC 9457 Problem Details responses.

#### Primary Web UI Steps
1. **Inline Modal Form Validation Errors**:
   - Click **New Refund Request** (`data-testid="new-refund-button"`).
   - Leave `Order ID` blank and click submit: verify inline validation error appears (`data-testid="order-id-error"`, `"Order ID is required"`).
   - Enter invalid format `ord-1001`, `INV-1001`, or `ORD-100`: verify format validation error stating `Order ID must follow format ORD-####`.
   - Leave customer request textarea blank or whitespace-only: verify inline validation error.
2. **Client-Side File Picker Restrictions**:
   - In file upload picker, attempt selecting a disallowed file (e.g. `.mp4`, `.pdf`, `.exe`): verify immediate file error alert (`data-testid="file-error"`).
   - Attempt selecting an image file exceeding 5MB: verify client-side rejection banner before network transmission.

#### Secondary RFC 9457 Problem Details Reference Table
| Test Case | Method & Endpoint | Payload / Condition / Headers | Expected Status Code | RFC 9457 Problem Details Type & Detail |
| :--- | :--- | :--- | :---: | :--- |
| **Malformed Order ID (lowercase)** | `POST /v1/refunds` | `{"order_id": "ord-1001", "customer_request_text": "Defective"}` | `422 Unprocessable Entity` | Pydantic regex mismatch against `^ORD-\d{4}$` |
| **Malformed Order ID (wrong prefix)** | `POST /v1/refunds` | `{"order_id": "INV-1001", "customer_request_text": "Defective"}` | `422 Unprocessable Entity` | Pydantic regex mismatch against `^ORD-\d{4}$` |
| **Blank Order ID** | `POST /v1/refunds` | `{"order_id": "", "customer_request_text": "Help"}` | `422 Unprocessable Entity` | `String should have at least 1 character` |
| **Blank Request Text** | `POST /v1/refunds` | `{"order_id": "ORD-1001", "customer_request_text": "   "}` | `422 Unprocessable Entity` | `customer_request_text cannot be blank` |
| **Nonexistent Refund** | `GET /v1/refunds/ref_nonexistent` | Unknown refund ID | `404 Not Found` | `urn:problem:not-found`: `"Refund request 'ref_nonexistent' not found"` |
| **Sub-Resolution Image** | `POST /v1/refunds/{id}/evidence` | Upload image `< 50x50` px (e.g. 30x30) | `400 Bad Request` | `urn:problem:invalid-image-dimension`: `"Image dimensions (30x30) are below minimum required resolution of 50x50 pixels"` |
| **Over-Resolution Image** | `POST /v1/refunds/{id}/evidence` | Upload image `> 8192x8192` px (e.g. 9000x9000) | `400 Bad Request` | `urn:problem:invalid-image-dimension`: `"Image dimensions exceed maximum allowed resolution of 8192x8192 pixels"` |
| **Video File Rejection** | `POST /v1/refunds/{id}/evidence` | Upload `.mp4` or `.mov` video file | `400 Bad Request` | `urn:problem:unsupported-media-type`: Video disallowed; images only |
| **Oversized Image File** | `POST /v1/refunds/{id}/evidence` | Upload image `> 5MB` | `413 Payload Too Large` | `urn:problem:payload-too-large`: File exceeds 5MB ceiling |
| **Infected Malware Quarantined** | `GET /v1/refunds/{id}/evidence/{idx}` | Attempt downloading infected evidence file | `403 Forbidden` | `urn:problem:infected-evidence`: `"Evidence file blocked: flagged as infected by security scan"` |
| **Missing Authorization** | `POST /v1/refunds/{id}/override` | Missing `Authorization` header with `auth_require_jwt=true` | `401 Unauthorized` | `urn:problem:unauthorized`: `"Authorization header required"` |
| **Agent Limit Exceeded** | `POST /v1/refunds/{id}/override` | Agent approving `$150.00` (`X-User-Role: agent`) | `403 Forbidden` | `urn:problem:forbidden`: `"Refund amount $150.00 exceeds your agent approval limit of $100.00."` |

---

### TC-15: Supervisor Proof Request from Escalation Queue
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds/{refund_id}/request-proof`
- **Goal**: Confirm that an authorized supervisor reviewing an escalated refund can request targeted customer proof using standalone mock order `ORD-1015` ($1,200.00, 4K OLED Gaming Monitor). The request routes to `escalated` ($1,200.00 > $500.00 limit); the supervisor opens the drawer, clicks "Request Proof", submits a custom inquiry prompt, transitions the claim to `awaiting_clarification`, and inspects clarification history.

#### Primary Web UI Steps
1. **Submit New Refund Request**:
   - In the Web UI (`http://localhost:5173`), click the **New Refund Request** button (`data-testid="new-refund-button"`).
   - Enter `Order ID`: `ORD-1015`.
   - Enter `Customer Request`: `"The monitor arrived with severe screen cracks and flickering, request full refund"`.
   - Leave file/image attachments empty.
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
2. **Verify Escalated Queue Placement**:
   - In `RefundQueueTable`, click the **Escalated** tab (or find the row for `ORD-1015`).
   - Verify the ticket displays Status badge `Escalated` (`status: "escalated"`), decision `escalate`, category `damaged`, and refund amount `$1,200.00`.
3. **Switch User Role to Supervisor or Senior Manager**:
   - In the top header role selector dropdown (`data-testid="role-switcher"`), switch the active role to `Supervisor ($500)` or `Senior Manager ($2,500)`.
4. **Open Detail Drawer and Trigger Proof Request**:
   - Click the `ORD-1015` ticket row to open `RefundDetailDrawer`.
   - In the drawer actions section, click the **Request Proof** button (`data-testid="request-proof-button"` / `data-testid="escalate-prompt-button"`).
   - The `RequestProofModal` opens.
5. **Enter Proof Request Prompt**:
   - In `RequestProofModal`, enter the proof prompt (`data-testid="proof-inquiry-textarea"`):
     `"Please upload high-resolution photos of the cracked screen and the outer packaging box."`
   - In customer name input (`data-testid="customer-name-input"`), enter `"Marcus Vance"`.
   - Click **Submit Proof Request** (`data-testid="request-proof-submit-button"`).
6. **Verify Immediate Status Transition**:
   - Verify the ticket status badge immediately transitions to `Awaiting Clarification` (`status: "awaiting_clarification"`), with `decision` reset to `null` awaiting customer submission.
7. **Verify Draft Email and Clarification History**:
   - In `RefundDetailDrawer`, view the **Customer Email Draft** tab and confirm it displays the generated email containing the prompt and upload instructions.
   - In `ClarificationHistoryViewer`, confirm a clarification cycle is recorded logging the supervisor's proof request prompt and timestamp.
8. **Customer Evidence Submission Follow-up**:
   - Click **Upload Evidence** in the drawer and attach `cracked_screen.png`: workflow resumes automatically to evaluate the customer's proof.

#### Secondary CLI Alternative (`curl`) Reference
```bash
curl -X POST "http://127.0.0.1:8000/v1/refunds/<refund_id>/request-proof" \
  -H "Content-Type: application/json" \
  -H "X-User-Role: supervisor" \
  -d '{
    "proof_prompt": "Please upload high-resolution photos of the cracked screen and the outer packaging box.",
    "customer_name": "Marcus Vance"
  }'
```
Expected Status: `200 OK` returning `status: "awaiting_clarification"`, `decision: null`.

---

### TC-16: Product Mismatch Detection & Customer Clarification
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` $\rightarrow$ `POST /v1/refunds/{id}/clarify` $\rightarrow$ `GET /v1/refunds/{id}`
- **Goal**: When customer request text describes a product conflicting with order records (e.g., claiming for a "mirrorless camera" when `ORD-1008` is a "Smart Fitness Watch"), the system pauses in "Awaiting Clarification" (`failed_rules: ["product_mismatch"]`), displays the discrepancy in the drawer inquiry draft, and resumes to auto-approval once the customer confirms the watch return.

#### Primary Web UI Steps
1. **Submit Request with Item Discrepancy**:
   - Click **New Refund Request** (`data-testid="new-refund-button"`).
   - Enter `Order ID`: `ORD-1008`.
   - Enter `Customer Request`: `"I ordered this mirrorless camera but received the wrong lens bundle. I would like to return it for a refund."`.
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
2. **Verify Clarification Pause in Awaiting Clarification Tab**:
   - In `RefundQueueTable`, navigate to the **Awaiting Clarification** tab.
   - Locate `ORD-1008` and click to open `RefundDetailDrawer`.
   - Confirm status badge `Awaiting Clarification`, `policy_status: "ambiguous"`, and `failed_rules: ["product_mismatch"]`.
   - In drawer overview, check reasoning highlighting product discrepancy (camera vs Smart Fitness Watch).
   - In **Customer Email Draft** tab, verify polite inquiry email referencing `ORD-1008` and the Smart Fitness Watch.
   - In `ClarificationHistoryViewer`, verify Cycle 1 turn item.
3. **Submit Customer Clarification via Drawer Action**:
   - In drawer actions, click **Submit Clarification** (`data-testid="drawer-clarify-button"`).
   - In modal textarea (`data-testid="clarification-response-textarea"`), enter:
     `"Apologies for the mix-up! I was referencing order ORD-1008 for my Smart Fitness Watch. The package is completely unopened in original packaging, but I changed my mind and would like to return it."`
   - Click **Submit Response** (`data-testid="clarification-submit-button"`).
4. **Verify Workflow Resumption to Completed Tab**:
   - Modal closes; workflow automatically resumes.
   - Within 2–3 seconds, ticket moves to the **Completed** tab with Decision badge `Approved` (`auto_approve`), category `changed_mind`, and approved email draft with RMA code `RMA-1008-...`.

#### Secondary CLI Alternative (`curl`) Reference
- Submit `POST /v1/refunds` with mismatched text; verify pause at `GET /v1/refunds/<id>`; reply with `POST /v1/refunds/<id>/clarify`; verify approval at `GET /v1/refunds/<id>`.

---

### TC-17: Wrong Item Photo Evidence Verification & Multimodal Inspection
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds` $\rightarrow$ `POST /v1/refunds/{id}/evidence` $\rightarrow$ `GET /v1/refunds/{id}`
- **Goal**: Validate processing of `wrong_item` claims (`ORD-1002`, Noise-Cancelling Headphones, $500.00). Claims without photos pause under "Awaiting Clarification" (`failed_rules: ["wrong_item_verification"]`); uploading wrong item photos via the drawer resumes Bedrock vision inspection, verifying 3 possible outcomes (Auto-Approve, Deny, Escalate).

#### Primary Web UI Steps
1. **Submit Wrong Item Claim Without Photos**:
   - Click **New Refund Request** (`data-testid="new-refund-button"`).
   - Enter `Order ID`: `ORD-1002`.
   - Enter `Customer Request`: `"I received the wrong item in my package. Instead of the Noise-Cancelling Headphones I ordered, the delivery box contained a computer keyboard."`.
   - Click **Submit Refund Request** (`data-testid="create-refund-submit-button"`).
2. **Verify Wrong Item Proof Pause**:
   - In `RefundQueueTable`, switch to the **Awaiting Clarification** tab.
   - Locate `ORD-1002` and open `RefundDetailDrawer`.
   - Confirm status badge `Awaiting Clarification`, category `wrong_item`, and `failed_rules: ["wrong_item_verification"]`.
   - In Customer Email Draft tab, verify email requesting photos of the wrong item and shipping label/packing slip.
3. **Upload Wrong Item Photo via Drawer**:
   - In drawer, click **Upload Evidence** (`data-testid="upload-evidence-button"`).
   - Select photo depicting the received item (`received_wrong_keyboard.jpg`, $\le$ 5MB).
   - Card appears in `EvidenceGallery` with dimensions and clean scan badge.
   - Background workflow automatically resumes (`resume_refund_workflow`).
4. **Verify Multimodal Vision Inspection Outcomes**:
   - The multimodal vision model inspects the image bytes. Observe the outcome:
     - **Outcome 1 (Distinct Item Verified)**: Moves to **Completed** tab with Decision badge `Approved` (`auto_approve`), drawer reasoning confirms received item does not match headphones, RMA `RMA-1002-...` generated.
     - **Outcome 2 (Correct Item Depicted / Claim Refuted)**: Moves to **Completed** tab with Decision badge `Denied` (`deny`), drawer reasoning refutes claim, denial email without RMA.
     - **Outcome 3 (Inconclusive / Blurry Photo)**: Moves to **Escalated** tab (`decision: "escalate"`), drawer reasoning notes inconclusive photo for supervisor review.

#### Secondary CLI Alternative (`curl`) Reference
- Submit intake, verify pause, upload evidence via `POST /v1/refunds/<id>/evidence`, verify outcome at `GET /v1/refunds/<id>`.

---

### TC-18: Amazon Cognito & OAuth2 JWT Authentication & RBAC Controls
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: Bearer JWT headers on `/v1/refunds/{id}/override`
- **Goal**: Confirm header authentication badge states, interactive demo Cognito sign-in (`data-testid="auth-token-button"`), JWT claims inspection, back-office operations with token, and sign-out fallback to dev mode.

#### Primary Web UI Steps
1. **Observe Dev Mode Simulated Auth**:
   - In the top navigation header, locate the authentication status badge (`data-testid="auth-status-badge"`).
   - Confirm it displays `Dev Mode: Simulated`, indicating local development mode with header-based identity active.
2. **Connect Demo Cognito Token**:
   - Click the **Sign in with Cognito (Demo)** button (`data-testid="auth-token-button"`).
   - Verify that the auth status badge updates to `Cognito: Connected` (with green indicator).
   - Tooltip / badge details display user identity (`usr_sup_401` or operator ID) and simulated JWT claims (`cognito:groups: ["supervisors"]`).
3. **Perform Back-Office Operation with Simulated Token**:
   - Open an escalated claim in `RefundDetailDrawer` and submit a manual override.
   - Confirm the request succeeds with `Authorization: Bearer <jwt>` passed to the backend.
4. **Sign Out to Return to Dev Mode**:
   - Click the **Sign out** / clear token button (`data-testid="auth-token-button"` / `data-testid="clear-token"`).
   - Verify that the badge reverts to `Dev Mode: Simulated`.

#### Secondary API Reference (`curl`)
- With valid JWT:
  ```bash
  curl -X POST "http://127.0.0.1:8000/v1/refunds/<id>/override" \
    -H "Authorization: Bearer <valid_jwt>" \
    -H "Content-Type: application/json" \
    -d '{"override_decision": "approve", "override_reason": "Cognito token authorized"}'
  ```
- With bad JWT: returns `401 Unauthorized` RFC 9457 Problem Details (`urn:problem:unauthorized`).

---

### TC-19: Role-Based Tiered Approval Limits & Multi-Tier Escalation
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds/{refund_id}/override`
- **Goal**: Verify dollar approval limits per role using the header role switcher (`data-testid="role-switcher"`):
  - **Agent**: up to **$100.00**
  - **Supervisor**: up to **$500.00**
  - **Senior Manager**: up to **$2,500.00**
  Verify that exceeding thresholds displays `403 Forbidden` alert banners in the override modal.

#### Primary Web UI Steps
1. **Test Agent Limits ($100.00 Ceiling)**:
   - In the header, switch role to `Agent ($100)` via `data-testid="role-switcher"`.
   - On escalated ticket `ORD-1009` ($60.00): open drawer, click Manual Override (`data-testid="override-action-button"`), choose Approve, submit: succeeds (HTTP 200).
   - On escalated ticket `ORD-1007` ($200.00): open drawer, click Manual Override, choose Approve, submit: blocked with red 403 Forbidden alert banner in modal (`data-testid="override-error-banner"`) stating amount $200.00 exceeds agent limit of $100.00.
2. **Test Supervisor Limits ($500.00 Ceiling)**:
   - Switch role to `Supervisor ($500)` via `data-testid="role-switcher"`.
   - On `ORD-1007` ($200.00): open drawer, click Manual Override, choose Approve, submit: succeeds.
   - On escalated ticket `ORD-1003` ($750.00): open drawer, click Manual Override, choose Approve, submit: blocked with red 403 Forbidden alert banner stating amount $750.00 exceeds supervisor limit of $500.00.
3. **Test Supervisor Manual Escalation to Senior Manager**:
   - On `ORD-1003` ($750.00): in `ManualOverrideModal`, choose decision **Escalate** (`data-testid="decision-choice-escalate"`), enter justification explaining escalation to Senior Manager, and click submit: succeeds. Ticket remains escalated with tier badge `Senior Manager` (`data-testid="escalation-tier-badge"`).
4. **Test Senior Manager Approval ($2,500.00 Ceiling)**:
   - Switch role to `Senior Manager ($2,500)` via `data-testid="role-switcher"`.
   - On `ORD-1003` ($750.00): open drawer, click Manual Override, choose Approve, submit: succeeds! Ticket moves to the **Completed** tab with Decision badge `Approved`.

#### Secondary CLI Alternative (`curl`) Reference
- Call `POST /v1/refunds/<id>/override` with `X-User-Role: agent` for $200: returns `403 Forbidden` (`urn:problem:forbidden`).
- Call with `X-User-Role: supervisor` for $200: returns `200 OK`.

---

### TC-20: Image Dimension Pre-Validation & Bounds Enforcement
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds/{refund_id}/evidence`
- **Goal**: Confirm client-side pre-validation and backend image dimension constraints (minimum 50x50 px, maximum 8192x8192 px), and verify automatic metadata extraction (`width`, `height`).

#### Primary Web UI Steps
1. **Open Upload Dialog**:
   - In `RefundDetailDrawer` for any active refund ticket, click **Upload Evidence** (`data-testid="upload-evidence-button"`).
2. **Sub-Resolution Image Rejection (< 50x50 px)**:
   - In the file selector, select a 30x30 icon image (`tiny_icon.png`).
   - Observe immediate client-side rejection banner (`data-testid="evidence-dimension-error"`) displaying minimum required resolution of 50x50 pixels. Upload is blocked prior to network transmission.
3. **Over-Resolution Image Rejection (> 8192x8192 px)**:
   - Select an image exceeding 8192x8192 pixels (e.g. 9000x9000).
   - Observe immediate client-side rejection banner (`data-testid="evidence-dimension-error"`) displaying maximum allowed resolution ceiling of 8192x8192 pixels.
4. **Valid Image Upload & Dimension Extraction**:
   - Select a standard 1600x1200 JPEG photograph (`damage_front.jpg`).
   - File uploads successfully.
   - In `EvidenceGallery`, verify the rendered evidence card displays extracted dimensions (`1600 x 1200`).

#### Secondary CLI Alternative (`curl`) Reference
- Uploading 30x30 image returns `400 Bad Request` with `urn:problem:invalid-image-dimension`.

---

### TC-21: Evidence Security Scanning & Malware Quarantine
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds/{refund_id}/evidence`, `GET /v1/refunds/{refund_id}/evidence/{idx}`
- **Goal**: Validate security scanning for uploaded customer evidence. Clean files display a green "Clean" badge with zoom preview; files with EICAR test signatures render an "Infected" badge, quarantine warning banner, and blocked preview placeholder.

#### Primary Web UI Steps
1. **Clean Evidence File Upload**:
   - In `RefundDetailDrawer`, click **Upload Evidence** and upload a genuine photo (`photo.jpg`).
   - In `EvidenceGallery`, observe initial scan status `pending`, updating within 1–2 seconds to a green "Clean" scan badge (`data-testid="evidence-scan-badge-clean"`).
   - Click the thumbnail: preview zoom modal opens (`data-testid="zoom-modal-image"`), and "Open original in new tab" link (`data-testid="open-original-link"`) is enabled.
2. **Malware Test File Upload (EICAR Signature)**:
   - Click **Upload Evidence** and select a file containing the EICAR test signature (`eicar_test.jpg`).
   - Observe the card renders a red "Infected" warning badge (`data-testid="evidence-scan-badge-infected"`).
   - Observe the quarantine alert banner (`data-testid="infected-evidence-warning"`).
   - Verify thumbnail preview is blocked and replaced with quarantined shield placeholder (`data-testid="evidence-infected-blocked"`), and "Open original" is disabled.

#### Secondary CLI Alternative (`curl`) Reference
- Attempting to download infected evidence via `GET /v1/refunds/<id>/evidence/0` returns `403 Forbidden` (`urn:problem:infected-evidence`).

---

### TC-22: Vision Prompts with Spatial Reasoning Guidance
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: Bedrock multimodal Converse prompts / Langfuse traces
- **Goal**: Verify that image dimensions and aspect ratios dynamically display on evidence cards in the drawer, and inject spatial reasoning guidance into Bedrock multimodal vision prompts.

#### Primary Web UI Steps
1. **Inspect Evidence Cards in Drawer**:
   - In `RefundDetailDrawer`, inspect evidence cards in `EvidenceGallery`.
   - Verify evidence cards display aspect ratio and dimensions (e.g. square macro 400x400 aspect ratio 1.0 vs landscape panoramic 3200x1800 aspect ratio 1.78).
2. **Inspect Backend Spatial Guidance**:
   - In developer console / Langfuse / backend logs, verify spatial reasoning guidance block injected into multimodal prompt (`Macro / Close-up perspective` vs. `Wide / High-resolution perspective`).

#### Secondary API Reference (`curl`)
- Prompt trace verification: user prompt contains `Evidence Image Spatial Guidance` block tailored to image dimensions.

---

### TC-23: Row Selection & Curated Queue Export
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `GET /v1/refunds/export`
- **Goal**: Verify row selection checkboxes (`data-testid="row-select-checkbox-<id>"`), toolbar selection counter badge (`data-testid="selected-count-badge"`), header select-all, "Clear Selection", CSV/JSON export dropdown, and `ExportCustomizationModal`.

#### Primary Web UI Steps
1. **Row Selection & Toolbar Counter**:
   - In `RefundQueueTable`, click row checkboxes (`data-testid="row-select-checkbox-<id>"` or row checkbox) for 2 specific tickets.
   - Observe toolbar selection counter badge (`data-testid="selected-count-badge"`) displaying `"2 selected"`.
2. **Header Select-All & Clear Selection**:
   - Click header select-all checkbox (`data-testid="select-all-checkbox"`): all rows in current tab become selected.
   - Click "Clear Selection" button (`data-testid="clear-selection-button"`): selection resets to 0.
3. **Export Dropdown (Selected vs All Records)**:
   - Select 2 rows, click Export dropdown (`data-testid="export-dropdown-button"`), choose **Export as CSV** (`data-testid="export-csv-button"`): browser downloads CSV containing only the 2 selected rows.
   - Clear selection (0 rows selected), click Export dropdown, choose **Export as JSON** (`data-testid="export-json-button"`): downloads JSON array of all tickets in active tab.
4. **Custom Export Modal**:
   - Click "Custom Export" (`data-testid="customize-export-menu-item"` / `data-testid="export-custom-button"`) to open `ExportCustomizationModal` (`data-testid="export-customization-modal"`).
   - Choose columns (`column-select-all` / `column-deselect-all` or individual checkboxes), choose delimiter (comma, semicolon, tab).
   - Click Export: verify downloaded file matches custom schema and delimiter.

#### Secondary CLI Alternative (`curl`) Reference
```bash
curl -G "http://127.0.0.1:8000/v1/refunds/export" \
  --data-urlencode "format=csv" \
  --data-urlencode "status=completed" \
  --output completed_refunds.csv
```

---

### TC-24: Scheduled Automated Queue Export Jobs & Email Delivery
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `POST /v1/refunds/export/schedules`, `POST /v1/refunds/export/schedules/{id}/trigger`
- **Goal**: Confirm opening the scheduled export interface (`data-testid="scheduled-exports-button"`), registering a schedule with cron expression (`0 9 * * *`), format, and recipients, and triggering ad-hoc test delivery.

#### Primary Web UI Steps
1. **Open Scheduled Exports**:
   - Click **Scheduled Exports** button (`data-testid="scheduled-exports-button"`).
   - The `ScheduledExportsModal` opens (`data-testid="scheduled-exports-modal"`).
2. **Register Scheduled Export**:
   - In `create-schedule-form`:
     - Name (`data-testid="schedule-name-input"`): `"Daily Escalation Queue Delivery"`
     - Format (`data-testid="schedule-format-select"`): `CSV`
     - Cron expression / frequency (`data-testid="schedule-frequency-select"`): `"0 9 * * *"`
     - Recipients (`data-testid="schedule-recipients-input"`): `"ops-lead@company.com, finance@company.com"`
     - Status filter: `Escalated`
   - Click **Save Schedule** (`data-testid="create-schedule-submit"`).
   - Verify new schedule card appears in active schedules list (`data-testid="schedule-list"`).
3. **Trigger Ad-Hoc Test Delivery**:
   - On the created schedule item, click **Trigger Test Delivery**.
   - Verify confirmation notification confirms report generated and delivered (`status: "sent"`, attachment name `Daily Escalation Queue Delivery.csv`).

#### Secondary CLI Alternative (`curl`) Reference
```bash
curl -X POST "http://127.0.0.1:8000/v1/refunds/export/schedules" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Daily Escalation Queue Delivery",
    "cron_expression": "0 9 * * *",
    "format": "csv",
    "recipients": ["ops-lead@company.com", "finance@company.com"],
    "status_filter": "escalated"
  }'
```

---

### TC-25: Operational Analytics & Longitudinal Trends
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `GET /v1/analytics/trends`, `GET /v1/analytics/export`
- **Goal**: Confirm opening the analytics dashboard (`data-testid="analytics-button"`), inspecting KPI cards, 30-day time-series charts, policy violation breakdown, and exporting analytics summary CSV.

#### Primary Web UI Steps
1. **Open Analytics Dashboard**:
   - In top navigation header, click the **Analytics** button (`data-testid="analytics-button"`).
2. **Inspect Operational KPIs & Trend Charts**:
   - Verify KPI cards:
     - Total Volume (`data-testid="kpi-total-volume"`)
     - Auto-Approval Rate (`data-testid="kpi-auto-approval-rate"`)
     - Average Processing Latency (`data-testid="kpi-average-latency"`)
     - Override Rate (`data-testid="kpi-override-rate"`)
     - Average Confidence (`data-testid="kpi-average-confidence"`)
   - Verify 30-day trend chart (`data-testid="analytics-trend-chart"`) with daily/weekly toggles (`data-testid="analytics-interval-daily"`).
   - Verify policy violation breakdown and category distribution (`data-testid="category-distribution"`).
3. **Export Analytics Report**:
   - Click **Export CSV** button (`data-testid="analytics-export-csv"` / `data-testid="analytics-export-button"`).
   - Confirm browser downloads `refund_analytics_summary.csv`.

#### Secondary CLI Alternative (`curl`) Reference
- `GET http://127.0.0.1:8000/v1/analytics/trends?days=30`
- `GET http://127.0.0.1:8000/v1/analytics/export?format=csv`

---

### TC-26: Policy Rules Inspection & Dynamic Schema Management
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `GET /v1/policies`, `POST /v1/policies/validate`
- **Goal**: Confirm opening the policy rules modal (`data-testid="policy-rules-button"`), viewing rules by category, exporting schema JSON, and testing candidate rule validation.

#### Primary Web UI Steps
1. **Open Policy Viewer**:
   - In header, click **Policy Rules** button (`data-testid="policy-rules-button"`).
   - The policy rules modal opens (`data-testid="policy-rule-viewer-modal"`).
2. **View Rules by Category**:
   - Under active policies tab (`data-testid="tab-active-policies"`), inspect rules across all 5 categories (`damaged`, `wrong_item`, `changed_mind`, `late_delivery`, `missing_item`).
   - Verify parameters: refund window days, eligible delivery statuses, and max order amount.
3. **Export Policy Schema**:
   - Click **Export JSON** / **Copy JSON** button (`data-testid="copy-json-button"`): downloads or copies active policy JSON.
4. **Test Candidate Rule Validation**:
   - In candidate rule validator tab/input, modify a rule (e.g. increase `damaged` refund window to 45 days).
   - Click Validate: verify success feedback (`data-testid="policy-success-toast"`, `"Policy configuration is valid"`).

#### Secondary CLI Alternative (`curl`) Reference
- `GET http://127.0.0.1:8000/v1/policies`
- `POST http://127.0.0.1:8000/v1/policies/validate`

---

### TC-27: Real-Time Server-Sent Events (SSE) Stream
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: `GET /v1/refunds/events`
- **Goal**: Verify live connection status indicator badge (`data-testid="polling-status"`), and observe cross-window real-time queue updates without manual page reload.

#### Primary Web UI Steps
1. **Live Connection Status**:
   - In the header / footer, locate the live connection badge (`data-testid="polling-status"` or table polling indicator `data-testid="table-polling-indicator"`), confirming green active/connected indicator.
2. **Multi-Window Real-Time Synchronization**:
   - Open two browser windows side-by-side (`Window A` and `Window B`) to `http://localhost:5173`.
   - In `Window A`, submit a new refund request or perform a manual override on an escalated ticket.
   - In `Window B`, observe that the queue table updates instantly in real time (e.g. new row appears, status badge updates) without needing a page refresh or manual button click.

#### Secondary CLI Alternative (`curl`) Reference
```bash
curl -N "http://127.0.0.1:8000/v1/refunds/events"
```

---

### TC-28: UI Error Presentations & RFC 9457 Problem Details Standardized Error Boundaries
- **Primary Interface**: Web UI (`http://localhost:5173`)
- **Secondary Endpoint**: Standardized RFC 9457 Problem Details error responses across all `/v1/...` routes
- **Goal**: Confirm UI error banner presentations (role limit alerts, payload too large alerts, invalid image dimension alerts) alongside the complete RFC 9457 Problem Details reference table.

#### Primary Web UI Steps
1. **Role Limit Alert Banners**:
   - In `ManualOverrideModal`, attempting an override exceeding the active role limit displays a red error banner (`data-testid="override-error-banner"`) containing the Problem Details message explaining the limit ceiling.
2. **Dimension Rejection Banners**:
   - In file picker, selecting an image < 50x50 or > 8192x8192 px displays immediate dimension alert (`data-testid="evidence-dimension-error"`).
3. **Payload Too Large Banners**:
   - Selecting an image > 5MB displays upload size error banner (`data-testid="file-error"`).
4. **Quarantine Alert Banners**:
   - Viewing infected evidence renders quarantine warning banner (`data-testid="infected-evidence-warning"`) and blocked preview placeholder (`data-testid="evidence-infected-blocked"`).

#### Secondary RFC 9457 Problem Details Reference Table
| Error Scenario | Target Endpoint | Input Condition | Expected Status | RFC 9457 Envelope Fields |
| :--- | :--- | :--- | :---: | :--- |
| **Disallowed File Type** | `POST /v1/refunds/{id}/evidence` | Upload `.exe` or `.txt` file | `400 Bad Request` | `type: "urn:problem:bad-request"`<br>`detail: "Disallowed file extension '.exe'"` |
| **Invalid JWT Token** | `POST /v1/refunds/{id}/override` | Bad Bearer token | `401 Unauthorized` | `type: "urn:problem:unauthorized"`<br>`detail: "Invalid or expired authentication token"` |
| **Limit Exceeded** | `POST /v1/refunds/{id}/override` | Agent approving $150 | `403 Forbidden` | `type: "urn:problem:forbidden"`<br>`detail: "Refund amount $150.00 exceeds your agent approval limit of $100.00"` |
| **Infected Evidence** | `GET /v1/refunds/{id}/evidence/{idx}` | Quarantined evidence | `403 Forbidden` | `type: "urn:problem:infected-evidence"`<br>`detail: "Evidence file blocked: flagged as infected by security scan"` |
| **Refund Not Found** | `GET /v1/refunds/ref_missing` | Nonexistent refund ID | `404 Not Found` | `type: "urn:problem:not-found"`<br>`detail: "Refund request 'ref_missing' not found"` |
| **Oversized File** | `POST /v1/refunds/{id}/evidence` | File > 5MB | `413 Payload Too Large` | `type: "urn:problem:payload-too-large"`<br>`detail: "File size exceeds maximum allowed limit of 5.0 MB"` |
| **Validation Error** | `POST /v1/refunds` | `{"order_id": "ord-1001"}` | `422 Unprocessable Entity` | `type: "urn:problem:validation-error"`<br>`detail: "Validation failed for request parameters"` |

---

### TC-29: Self-Hosted Langfuse Multi-Agent Observability & Trace Inspection
- **Primary Interface**: Langfuse Web Dashboard (`http://localhost:3000`)
- **Secondary Endpoint**: PostgreSQL traces table (`langfuse` DB) / Langfuse API
- **Goal**: Confirm that multi-agent LangGraph workflow executions automatically emit end-to-end telemetry traces to the local self-hosted Langfuse server, capturing agent decisions, tool invocations, token counts, and execution latencies tagged with the refund session ID.

#### Primary Web Dashboard Steps
1. **Launch Self-Hosted Langfuse Server**:
   - Ensure the local Langfuse Docker stack is running:
     ```bash
     docker compose -f docker-compose.langfuse.yml up -d
     ```
2. **Execute a Workflow in the Web UI**:
   - In the React Web UI (`http://localhost:5173`), submit a refund request (e.g. `ORD-1007` clear-cut return from TC-02 or `ORD-1005` late delivery from TC-05).
   - Note the generated `refund_id` (e.g. `ref_...`).
3. **Open Langfuse Dashboard & Sign In**:
   - In your browser, navigate to the Langfuse Web UI at **`http://localhost:3000`** (or direct URL `http://localhost:3000/project/cmv4ipiu40006yehlz76ztpb1/traces`).
   
   > [!TIP]
   > **Default Local Langfuse Credentials**:
   > - **Dashboard URL**: `http://localhost:3000`
   > - **Email**: `admin@example.com`
   > - **Password**: `Password123!456`
   > - **Organization**: `Demo Org`
   > - **Project**: `refund-processor` (ID: `cmv4ipiu40006yehlz76ztpb1`)
   > - **Direct Traces URL**: `http://localhost:3000/project/cmv4ipiu40006yehlz76ztpb1/traces`

   - Sign in using the credentials above, select project **`refund-processor`**, and click **Traces** in the left sidebar.
4. **Locate the Trace by Session ID**:
   - In the Traces list, locate the trace where **Session ID** matches the `refund_id` (e.g. `ref_...`) and **User ID** matches `customer-<refund_id>`.
   - Confirm that the trace tags include `["refund-request-processor", "multi-agent", "refund-workflow"]`.
5. **Inspect Hierarchical Agent Spans & Tool Calls**:
   - Click the trace row to open the execution tree:
     - **Root Span**: `LangGraph` workflow execution.
     - **Classifier Agent Span**: Request categorization, intent classification, and confidence scoring.
     - **Policy Checker Span**: Policy evaluation rules and external verification tool calls (e.g. `query_carrier_tracking` or `query_payment_transaction` with input arguments and outputs).
     - **Decision Agent Span**: Final determination synthesis (`auto_approve`, `deny`, `escalate`, or `awaiting_clarification`).
     - **Notifier Agent Span**: Approval or denial email formatting with RMA code generation.
   - Inspect step-level metrics: verify model name (e.g. `us.amazon.nova-2-lite-v1:0`), latency in milliseconds, and token usage counts.

#### Secondary Database / CLI Verification Reference
Query the Postgres database directly inside the container to confirm trace persistence:
```bash
docker exec refund-request-processor-db-1 psql -U postgres -d langfuse -c "SELECT id, name, user_id, session_id, timestamp FROM traces ORDER BY timestamp DESC LIMIT 5;"
```
Expected output confirms recent traces recorded with name `LangGraph`, matching `session_id`, and active timestamp.
