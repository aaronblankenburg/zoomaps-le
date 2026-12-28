/** Adjustable settings of the app. */
export const WALKING_SPEED_KMH = 4;
/** From this inaccuracy (radius in metres) on, GPS is no longer good enough as a start. */
export const GPS_MAX_ERROR_M = 40;
/** How far a viewpoint or position may be from the path at most. */
export const MAX_OFFSET_M = 30;
export const GPS_MAX_OFFSET_M = 80;
/** Up to this distance from the zoo a position counts as a measuring error, beyond it as preparing the visit elsewhere. */
export const AWAY_M = 100;
/** More targets at once cannot be ordered quickly. */
export const TOUR_MAX_STOPS = 25;
