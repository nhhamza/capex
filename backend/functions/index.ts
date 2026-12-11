import { getApps, initializeApp } from "firebase-admin/app";
import * as functions from "firebase-functions/v1";
import { createCheckoutSession, stripeWebhook } from "./billing.js";
import { exportFirestoreData, scheduledBackup } from "./export.js";

if (getApps().length === 0) {
  initializeApp();
}

// Billing functions
export const createCheckoutSessionFn = functions
  .region("us-central1")
  .https.onCall(createCheckoutSession);

export const stripeWebhookFn = functions
  .region("us-central1")
  .https.onRequest(stripeWebhook);

// Export/Backup functions
export const exportFirestoreDataFn = functions
  .region("us-central1")
  .https.onCall(exportFirestoreData);

export const scheduledBackupFn = functions
  .region("us-central1")
  .pubsub.schedule("0 2 * * *") // Daily at 2 AM UTC
  .timeZone("UTC")
  .onRun(scheduledBackup);
