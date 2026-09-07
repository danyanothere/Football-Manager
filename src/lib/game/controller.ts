// Единый источник истины: кто управляет клубом — человек или бот.
// НЕ определять бота по имени/аббревиатуре/списку. Только по владельцу.
export type Controller = 'HUMAN' | 'BOT';

export function getClubControllerType(club: { owner_id: string | null }): Controller {
  return club.owner_id ? 'HUMAN' : 'BOT';
}

export const isHuman = (club: { owner_id: string | null }) => getClubControllerType(club) === 'HUMAN';
export const isBot = (club: { owner_id: string | null }) => getClubControllerType(club) === 'BOT';
