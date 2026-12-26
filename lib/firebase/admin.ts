import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';
import { getMessaging, Messaging } from 'firebase-admin/messaging';

let adminDb: Firestore | null = null;
let adminMessaging: Messaging | null = null;

try {
  if (!getApps().length) {
    // In production, use service account credentials
    // For development, you can use the Firebase Admin SDK with default credentials
    // or provide a service account key JSON file

    let serviceAccount;

    try {
      serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_KEY
        ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY)
        : undefined;
    } catch (parseError) {
      console.error('Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY:', parseError);
      throw new Error('Invalid service account JSON configuration');
    }

    initializeApp({
      credential: serviceAccount
        ? cert(serviceAccount)
        : applicationDefault(),
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    });
  }

  adminDb = getFirestore();
  adminMessaging = getMessaging();
} catch (error) {
  const isDevelopment = process.env.NODE_ENV === 'development';
  const errorMessage = error instanceof Error ? error.message : String(error);

  if (isDevelopment) {
    console.warn('⚠️  Firebase Admin SDK initialization failed (development mode):');
    console.warn('   Error:', errorMessage);
    console.warn('   FIREBASE_SERVICE_ACCOUNT_KEY present:', !!process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
    console.warn('   Project ID:', process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
    console.warn('');
    console.warn('   To fix: Add FIREBASE_SERVICE_ACCOUNT_KEY to .env.local');
    console.warn('   See: https://firebase.google.com/docs/admin/setup#initialize-sdk');
  } else {
    console.error('CRITICAL: Firebase Admin SDK initialization failed in production:', error);
    // In production, this is a critical error that should be monitored/alerted
  }
}

export { adminDb, adminMessaging };
