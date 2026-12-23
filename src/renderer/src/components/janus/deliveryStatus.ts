import type { SuperAgentReview } from '../../../../shared/superagent'

/** Older builds saved provider errors and actual evidence gaps as unverified. */
export function reviewUnavailable(review?: SuperAgentReview) {
  return review?.state === 'unavailable' || (review?.state === 'unverified' && !review.criteria?.length && [
    'Evidence review could not finish.',
    'Verification was interrupted; continue explicitly to restore it.',
    'This continuation has no refreshed acceptance contract; earlier outcomes cannot prove completion of the new instruction.',
  ].includes(review.summary))
}
