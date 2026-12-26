/**
 * Singleton instance of the data service
 * This ensures we only create one instance across the application
 *
 * The data service is server-side only (API routes). Browsers never talk to
 * Firestore directly: the security rules deny all client access.
 */

import { FirestoreAdminDataService } from './firestore-admin-data-service';
import { IDataService } from '../abstractions/data-service';

let dataServiceInstance: IDataService | null = null;

export function getDataService(): IDataService {
  if (!dataServiceInstance) {
    dataServiceInstance = new FirestoreAdminDataService();
  }
  return dataServiceInstance;
}

/**
 * Reset the singleton instance (for testing only)
 */
export function resetDataService(): void {
  dataServiceInstance = null;
}

/**
 * Set a custom data service instance (for testing only)
 */
export function setDataService(service: IDataService): void {
  dataServiceInstance = service;
}
