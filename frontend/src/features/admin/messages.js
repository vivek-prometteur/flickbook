// Admin error messages by API error code (docs/design/openapi.yaml).
export const ADMIN_MESSAGES = {
  NOT_FOUND: 'It no longer exists. Go back and reload the list.',
  MOVIE_ALREADY_EXISTS:
    'A movie with this title, language and release date already exists (it may be archived).',
  MOVIE_ARCHIVED: 'Unarchive the movie before editing it.',
  CITY_ALREADY_EXISTS: 'This city already exists in this state.',
  CITY_NOT_FOUND: 'That city no longer exists.',
  CITY_HAS_THEATRES: 'Delete the theatres in this city first.',
  THEATRE_ALREADY_EXISTS: 'A theatre with this name already exists in this city.',
  THEATRE_NOT_FOUND: 'That theatre no longer exists.',
  THEATRE_HAS_DEPENDENTS: 'Delete the screens of this theatre first.',
  SCREEN_ALREADY_EXISTS: 'A screen with this name already exists in this theatre.',
  SCREEN_HAS_DEPENDENTS: 'This screen has shows and cannot be deleted.',
};
