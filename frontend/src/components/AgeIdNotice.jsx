import { requiresAgeId } from '../utils/ageRating.js'
import './AgeIdNotice.css'

export default function AgeIdNotice({ rating }) {
  if (!requiresAgeId(rating)) return null
  return <p className="age-id-notice">Age rating {rating}: Please bring ID to verify your age.</p>
}
