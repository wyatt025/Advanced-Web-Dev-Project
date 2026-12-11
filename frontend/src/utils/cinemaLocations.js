export const CINEMA_LOCATIONS = ['Tampere', 'Oulu']
export const DEFAULT_CINEMA_LOCATION = 'Tampere'
export const CINEMA_LOCATION_STORAGE_KEY = 'rioCinemaLocation'

export function isScreeningAtLocation(screening, location) {
  const searchText = `${screening.cinema || ''} ${screening.cinemaAddress || ''}`.toLocaleLowerCase()
  return searchText.includes(location.toLocaleLowerCase())
}
