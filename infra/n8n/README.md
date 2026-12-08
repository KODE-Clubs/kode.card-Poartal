# n8n integration

The three JSON files in `workflows/` are the deployment copies of the workflow definitions. They read the per-stage recipient addresses, the sender address, public links, and reminder settings from the portal Admin settings, which travel in each signed payload. The card-builder workflow (WF4) was retired when the PDF moved into the portal (addendum v2, section 7), so it is no longer here.

## Existing n8n container

The portal joins the existing `paymobautomation_app-network` network. n8n must receive these variables and be recreated once so the running process can read them:

| Variable | Value |
| --- | --- |
| `PORTAL_WEBHOOK_SECRET` | Same value as the portal `.env` |
| `PORTAL_INTERNAL_KEY` | Same value as the portal `.env` |
| `PORTAL_BASE_URL` | `http://api:3000` |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE` | `false` |
| `NODE_FUNCTION_ALLOW_BUILTIN` | `crypto` |

The portal Compose project supplies the `api` network alias. Gotenberg is only reached by the portal itself now, so n8n no longer needs it. n8n keeps its existing `n8n_data` volume.

## Import and activate

Import each file from `workflows/` into the existing n8n instance. All three remain inactive until configuration is complete. Configure the `KODE SMTP` credential (or the Microsoft Graph credential for the shared mailbox) on each email node, set WF3 as the error workflow of WF1 and WF2, then activate all three.

Keep the Admin settings `workflowEndpoints.eventRouter` path aligned with the WF1 webhook path `portal-events`. There is no `card-build` path any more.

## Recipients and sender

Set the four stage addresses (HR, Marketing, IT, Admin), the sender address, and the reminder interval in the portal Admin console. They are carried in every signed payload under `delivery.recipients` and `delivery.mailFrom`, and WF2 and WF3 can also read them from `GET /internal/delivery-settings`. The optional n8n variables `MAIL_TO_HR`, `MAIL_TO_MARKETING`, `MAIL_TO_IT`, `MAIL_TO_ADMIN` and `MAIL_FROM` are only a fallback for a portal whose Admin settings are still empty. Mail credentials stay in n8n and in the deployment environment, never in the portal database or the UI.

