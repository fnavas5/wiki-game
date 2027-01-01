// One country, one name, so people known by the same nationality match.
// Shared by the game (game.js), the past-puzzle pages (api/pages.js) and the
// social posts (scripts/slide-words.mjs). Applied when people.json is loaded,
// not saved into it, so the weekly data refresh can't undo it.

// Wikidata sometimes gives a country under a second item with its own name:
// Jude Bellingham's citizenship is "England" while every other English
// player's is "United Kingdom".
const SAME_COUNTRY = {
  'England': 'United Kingdom',
  'United States of America': 'United States',
  'Denmark': 'Kingdom of Denmark',
  'Roman Empire': 'Ancient Rome',
};

// Earlier states that count as one country of today: Isaac Newton's "Kingdom
// of England" and Alan Turing's "United Kingdom" are both British to a player.
// The old name stays available as a note on the tile.
//
// Left out on purpose, because their people belong to several countries of
// today: Ancient Rome, the Holy Roman Empire, the Russian Empire, the Soviet
// Union, Austria's empire, the Ottoman Empire, the British Raj, Yugoslavia,
// Czechoslovakia, the early Low Countries, and ancient or Chinese dynasties.
const EARLIER_NAMES = {
  'United Kingdom': ['Kingdom of England', 'Kingdom of Scotland', 'Kingdom of Great Britain', 'United Kingdom of Great Britain and Ireland',
    'Scotland', 'Wales', 'Principality of Wales', 'Kingdom of Wessex', 'Kingdom of Northumbria'],
  'Republic of Ireland': ['Kingdom of Ireland', 'Irish Republic', 'Irish Free State'],
  'France': ['Kingdom of France'],
  'Germany': ['German Empire', 'German Reich', 'Weimar Republic', 'Nazi Germany', 'allied-occupied Germany', 'West Germany', 'East Germany',
    'Prussia', 'Kingdom of Prussia', 'Brandenburg-Prussia', 'Confederation of the Rhine', 'Hamburg', 'Mecklenburg',
    'Kingdom of Bavaria', 'Duchy of Bavaria', 'Kingdom of Saxony', 'Electorate of Saxony', 'Kingdom of Hanover', 'Electorate of Hanover',
    'Kingdom of Württemberg', 'Duchy of Württemberg', 'Republic of Baden', 'Electorate of Cologne', 'Electoral Palatinate',
    'Grand Duchy of Berg', 'United Duchies of Jülich-Cleves-Berg', 'Grand Duchy of Mecklenburg-Schwerin', 'Duchy of Saxe-Eisenach',
    'Duchy of Saxe-Weimar-Eisenach', 'Duchy of Saxe-Coburg and Gotha', 'Saxe-Coburg-Saalfeld'],
  'Italy': ['Kingdom of Italy', 'Italian Social Republic', 'Florence', 'Republic of Florence', 'Duchy of Florence', 'Grand Duchy of Tuscany',
    'Republic of Venice', 'Republic of Genoa', 'Republic of Pisa', 'Papal States', 'Kingdom of Naples', 'Duchy of Milan', 'Duchy of Ferrara',
    'Cisalpine Republic'],
  'Spain': ['Crown of Castile', 'Kingdom of Spain', 'Spanish Empire'],
  'Portugal': ['Kingdom of Portugal'],
  'Kingdom of the Netherlands': ['Dutch Republic'],
  'Switzerland': ['Old Swiss Confederacy', 'Republic of Geneva'],
  'Poland': ['Kingdom of Poland', 'Congress Poland', 'Second Polish Republic'],
  'Czech Republic': ['Kingdom of Bohemia'],
  'Norway': ['Kingdom of Norway'],
  'Iceland': ['Icelandic Commonwealth'],
  'Serbia': ['Kingdom of Serbia'],
  'Romania': ['Kingdom of Romania', 'Socialist Republic of Romania'],
  'Albania': ["People's Socialist Republic of Albania"],
  'Iran': ['Pahlavi Iran', 'Qajar Iran'],
  'Iraq': ["Ba'athist Iraq"],
  'Syria': ["Ba'athist Syria"],
  'Lebanon': ['State of Greater Lebanon'],
  'Egypt': ['United Arab Republic'],
  'Libya': ['Kingdom of Libya', "Great Socialist People's Libyan Arab Jamahiriya"],
  'Ethiopia': ['Ethiopian Empire'],
  'Democratic Republic of the Congo': ['Zaire', 'Republic of the Congo (Léopoldville)'],
  'Vietnam': ['North Vietnam', 'South Vietnam'],
  'Hong Kong': ['British Hong Kong'],
  'Jamaica': ['Colony of Jamaica'],
  'Mexico': ['Second Mexican Empire'],
};
const TODAY = new Map(Object.entries(EARLIER_NAMES).flatMap(([now, old]) => old.map((o) => [o, now])));

// People the list above would get wrong.
const KEEP_AS_LISTED = new Set(['Q301']); // El Greco: a Greek painter, listed under Castile and Venice
const MAIN = {
  Q47674: 'Italy', // Amerigo Vespucci, from Florence; listed under Castile first
  Q737533: 'France', // Louis XIII, King of France; listed under Navarre first
};

// The person's citizenships under today's names, main one first, plus
// "earlier": [{ now, old: [...] }] for the old names that were replaced.
export function modernCountries(p) {
  const same = (c) => SAME_COUNTRY[c] ?? c;
  const modern = (c) => (KEEP_AS_LISTED.has(p.id) ? same(c) : TODAY.get(c) ?? same(c));
  const listed = [...new Set(p.countries.map(modern))];
  const country = listed.includes(MAIN[p.id]) ? MAIN[p.id] : modern(p.country);
  const countries = [country, ...listed.filter((c) => c !== country)];
  const earlier = countries
    .map((now) => ({ now, old: p.countries.filter((c) => modern(c) === now && TODAY.get(c) === now) }))
    .filter((e) => e.old.length);
  return { country, countries, earlier };
}
