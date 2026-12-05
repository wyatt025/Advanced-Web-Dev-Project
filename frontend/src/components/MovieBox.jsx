import './MovieBox.css'
import { Link } from 'react-router-dom'

function MovieBox({ id, title, genre, rating, posterUrl, comingSoon, isNewMovie }) {
  return (
    <article className="movie-box">
      <Link
        className="movie-box__link"
        to={`/movies/${id}`}
      >
        <div className="movie-box__poster">
          {posterUrl && <img src={posterUrl} alt={`${title} poster`} />}
        </div>
        <div className="movie-box__details">
          <h2>{title}</h2>
          {genre && <p>{genre}</p>}
          {rating && <p className="movie-box__rating">Rating: {rating}</p>}
        </div>
        {(comingSoon || isNewMovie) && <div className="movie-box__badges">
          {comingSoon && <span className="movie-box__coming-soon">Coming Soon</span>}
          {isNewMovie && <span className="movie-box__new">New Movie</span>}
        </div>}
      </Link>
    </article>
  )
}

export default MovieBox
