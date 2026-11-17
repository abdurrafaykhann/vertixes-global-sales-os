import { safeEqual } from "./secrets";

/**
 * Authorises a scheduled request. Vercel sends `Authorization: Bearer <CRON_SECRET>` to path-targeted
 * schedules when CRON_SECRET is set on the project. Fails CLOSED: with no secret configured nothing is
 * authorised, so the route can never be left open by forgetting a variable.
 */
export function isAuthorizedCron(authorizationHeader: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16) return false;
  if (!authorizationHeader) return false;
  return safeEqual(authorizationHeader, `Bearer ${secret}`);
}
