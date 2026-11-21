import { handle } from "@/server/services/outreach-campaigns/http";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";
import { VaultError } from "@/server/services/crypto";
import { rotateCredentials } from "@/server/services/vault-rotation";

/**
 * Re-encrypts every stored credential under the active key version (VAULT_ACTIVE_VERSION). Safe to repeat:
 * credentials already on the active version are left alone, and one that fails is reported and untouched.
 */
export async function POST() {
  return handle(async (userId) => {
    try {
      return await rotateCredentials({ userId });
    } catch (err) {
      if (err instanceof VaultError) throw new CampaignValidationError([err.message]);
      throw err;
    }
  });
}
