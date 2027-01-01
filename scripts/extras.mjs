// The Instagram posts that aren't about yesterday's puzzle, by the day they go
// out. A day that isn't listed here gets the usual puzzle post (slide-words.mjs).
//
// Every fact and quote was checked against the Wikipedia article in `from`, and
// each post credits it. To add a day, pick a kind:
//
//   question  q (the first slide), a (the answer, a few words), more
//   quote     quote (___ is the blank), by, options (three), right (0-2), more
//   date      year, q (the first slide), a (what happened), more
//   lie       name, says (three statements), lie (0-2), truth
//   met       people (two, with their years), yes, a (the headline), more
//
// person / people[].id: who to show, by Wikidata id, from people.json. `image`
// gives a Wikimedia Commons file instead. Only public domain pictures are drawn.
// Don't name anyone who is still to come in the game: such a post is skipped.

import { dailyPuzzle, puzzleNumber } from '../public/daily.js';

export const EXTRAS = {
  '2027-01-05': { kind: 'question', person: 'Q9588', from: ['Richard Nixon'],
    q: 'What helped Richard Nixon pay for his first election campaign?', a: 'Poker winnings',
    more: 'He became a very good five-card stud player in the Navy, and put his winnings towards a run for Congress.' },
  '2027-01-06': { kind: 'quote', person: 'Q905', from: ['The Metamorphosis'],
    quote: 'As Gregor Samsa awoke one morning from uneasy dreams he found himself transformed in his bed into a gigantic ___.',
    options: ['bird', 'insect', 'wolf'], right: 1, by: 'Franz Kafka, The Metamorphosis',
    more: 'From the first English translation, by Willa and Edwin Muir, 1933.' },
  '2027-01-08': { kind: 'met', from: ['Hieronymus Bosch', 'Nostradamus'], yes: true, a: 'Yes, for 12 years.',
    people: [{ id: 'Q130531', name: 'Hieronymus Bosch', born: 1450, died: 1516, about: 'c. 1450' }, { id: 'Q39978', name: 'Nostradamus', born: 1503, died: 1566 }],
    more: 'Nostradamus was 12 when the painter was buried in 1516.' },
  '2027-01-09': { kind: 'date', year: 2007, from: ['IPhone (1st generation)'],
    q: 'Steve Jobs walked on stage and introduced three devices. What were they?', a: 'All three were the iPhone.',
    more: 'He described an iPod with touch controls, a mobile phone and an internet communicator, in one device.' },
  '2027-01-10': { kind: 'lie', person: 'Q23', name: 'George Washington', from: ['George Washington'], lie: 1,
    says: ['He lost all of his teeth except one.', 'His false teeth were made of wood.', 'The king of Spain helped him breed mules.'],
    truth: 'They were metal, ivory, bone, animal teeth and human teeth.' },
  '2027-01-12': { kind: 'question', person: 'Q7251', from: ['Alan Turing'],
    q: 'Why did Alan Turing cycle to work in a gas mask?', a: 'Hay fever',
    more: 'It kept the pollen off. He also chained his mug to a radiator so that nobody could steal it.' },
  '2027-01-13': { kind: 'quote', person: 'Q37621', from: ['Leviathan (Hobbes book)'],
    quote: '…and the life of man, solitary, poor, nasty, brutish, and ___.',
    options: ['dull', 'short', 'cold'], right: 1, by: 'Thomas Hobbes, Leviathan',
    more: 'He was describing life without any government.' },
  '2027-01-15': { kind: 'met', from: ['Wright brothers', 'Neil Armstrong'], yes: true, a: 'Yes, for 17 years.',
    people: [{ image: 'File:Orville Wright 1905-crop.jpg', name: 'Orville Wright', born: 1871, died: 1948 }, { id: 'Q1615', name: 'Neil Armstrong', born: 1930, died: 2012 }],
    more: 'Armstrong, the first person on the Moon, was 17 when the co-inventor of the airplane died in 1948.' },
  '2027-01-16': { kind: 'date', year: 1605, from: ['Don Quixote'],
    q: 'A novel about a man who thinks he is a knight came out in Spain. Which one?', a: 'Don Quixote',
    more: 'It was a hit at once. Most of the 400 copies of the first edition were sent to the Americas.' },
  '2027-01-17': { kind: 'lie', person: 'Q937', name: 'Albert Einstein', from: ['Albert Einstein'], lie: 2,
    says: ['He was very slow to learn to talk.', 'He taught himself calculus as a child.', 'He was bad at maths at school.'],
    truth: 'Even in the entrance exam he failed, he shone in maths and physics.' },
  '2027-01-19': { kind: 'question', from: ['Buzz Aldrin'],
    q: 'How did Buzz Aldrin get the name Buzz?', a: 'From “buzzer”',
    more: 'It was how his sister said “brother”. He made Buzz his legal first name in 1988.' },
  '2027-01-20': { kind: 'quote', person: 'Q8739', from: ['Archimedes'],
    quote: 'Give me a place to stand on, and I will move the ___.',
    options: ['Sun', 'sea', 'Earth'], right: 2, by: 'attributed to Archimedes',
    more: 'He was talking about levers.' },
  '2027-01-22': { kind: 'met', from: ['Jules Verne', 'Salvador Dalí'], yes: true, a: 'Yes, for 10 months.',
    people: [{ id: 'Q33977', name: 'Jules Verne', born: 1828, died: 1905 }, { id: 'Q5577', name: 'Salvador Dalí', born: 1904, died: 1989 }],
    more: 'Dalí was born in May 1904, and Verne died in March 1905.' },
  '2027-01-23': { kind: 'date', year: 1849, person: 'Q234572', from: ['Elizabeth Blackwell'],
    q: 'Elizabeth Blackwell got a medical degree. How did she get into the college?', a: 'The students voted yes as a joke.',
    more: 'She became the first woman to earn a medical degree in the United States.' },
  '2027-01-24': { kind: 'lie', person: 'Q254', name: 'Mozart', from: ['Wolfgang Amadeus Mozart'], lie: 2,
    says: ['He played for royalty as a small child.', 'He bought himself a billiard table.', 'He got a pauper\'s burial because he was broke.'],
    truth: 'He had a common grave, which was the custom in Vienna then.' },
  '2027-01-25': { kind: 'date', year: 1890, person: 'Q230299', from: ['Nellie Bly'],
    q: 'Nellie Bly got home from a trip around the world. How long had it taken her?', a: '72 days',
    more: 'The reporter set out to beat Phileas Fogg\'s 80 days, and met his creator, Jules Verne, on the way.' },
  '2027-01-26': { kind: 'question', person: 'Q183246', from: ['Samuel Colt'],
    q: 'How did Samuel Colt earn the money to develop his revolver?', a: 'Laughing gas shows',
    more: 'He toured with a portable laboratory, as “the celebrated Dr. Colt of New-York, London and Calcutta”.' },
  '2027-01-27': { kind: 'quote', person: 'Q36322', from: ['Pride and Prejudice'],
    quote: 'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a ___.',
    options: ['wife', 'house', 'hobby'], right: 0, by: 'Jane Austen, Pride and Prejudice',
    more: 'It is the first line of the novel.' },
  '2027-01-29': { kind: 'met', from: ['Galileo Galilei', 'Isaac Newton'], yes: false, a: 'No. They missed by 361 days.',
    people: [{ id: 'Q307', name: 'Galileo', born: 1564, died: 1642 }, { id: 'Q935', name: 'Isaac Newton', born: 1643, died: 1727 }],
    more: 'Galileo died on January 8, 1642. Newton was born on January 4, 1643, in today\'s calendar.' },
  '2027-01-30': { kind: 'date', year: 1969, from: ['The Beatles\' rooftop concert'],
    q: 'The Beatles played in public for the last time. Where?', a: 'On their office roof',
    more: 'They played for 42 minutes before the police told them to turn it down. John Lennon: “I hope we\'ve passed the audition.”' },
  '2027-01-31': { kind: 'lie', person: 'Q692', name: 'William Shakespeare', from: ['William Shakespeare'], lie: 0,
    says: ['We know he was born on April 23.', 'He left his wife his second best bed.', 'His grave has a curse on it.'],
    truth: 'That is a tradition. We only know he was baptised on April 26.' },
  '2027-02-02': { kind: 'question', person: 'Q5679', from: ['Lord Byron'],
    q: 'Lord Byron\'s college banned dogs. What pet did he keep there instead?', a: 'A tame bear',
    more: 'The rules of Trinity College, Cambridge, said nothing about bears.' },
  '2027-02-03': { kind: 'quote', person: 'Q5686', from: ['A Tale of Two Cities'],
    quote: 'It was the best of times, it was the worst of times, it was the age of ___…',
    options: ['gold', 'kings', 'wisdom'], right: 2, by: 'Charles Dickens, A Tale of Two Cities',
    more: 'The next words are “it was the age of foolishness”.' },
  '2027-02-05': { kind: 'met', from: ['Marie Curie', 'Marilyn Monroe'], yes: true, a: 'Yes, for 8 years.',
    people: [{ id: 'Q7186', name: 'Marie Curie', born: 1867, died: 1934 }, { id: 'Q4616', name: 'Marilyn Monroe', born: 1926, died: 1962 }],
    more: 'Monroe was 8 years old when Curie died in 1934.' },
  '2027-02-06': { kind: 'date', year: 1971, person: 'Q174979', from: ['Alan Shepard', 'Apollo 14'],
    q: 'Alan Shepard played a sport on the Moon. Which one?', a: 'Golf',
    more: 'He fixed a six-iron head to a tool handle and hit two balls. He joked that one went “miles and miles and miles”.' },
  '2027-02-07': { kind: 'lie', person: 'Q5686', name: 'Charles Dickens', from: ['Charles Dickens'], lie: 1,
    says: ['He left school at 12 to work in a factory.', 'He finished his last novel just in time.', 'He survived a deadly train crash.'],
    truth: 'The Mystery of Edwin Drood was never finished.' },
  '2027-02-09': { kind: 'question', person: 'Q7245', from: ['Mark Twain'],
    q: 'Mark Twain was an inventor too. What was his most successful invention?', a: 'A sticky scrapbook',
    more: 'The pages had dried glue on them, so you only had to wet them. More than 25,000 were sold.' },
  '2027-02-10': { kind: 'quote', person: 'Q1035', from: ['Charles Darwin'],
    quote: 'Constant companion and a friend in old age … better than a ___ anyhow.',
    options: ['dog', 'book', 'butler'], right: 0, by: 'Charles Darwin, on having a wife',
    more: 'He wrote a list for and against marrying. Against: “less money for books”.' },
  '2027-02-12': { kind: 'date', year: 1809, from: ['Abraham Lincoln', 'Charles Darwin'],
    q: 'Abraham Lincoln was born. Which famous scientist was born the same day?', a: 'Charles Darwin',
    more: 'Lincoln was born in a log cabin in Kentucky, and Darwin in a wealthy home in Shrewsbury, England.' },
  '2027-02-13': { kind: 'date', year: 2000, from: ['Peanuts'],
    q: 'The last new strip of a famous comic was printed after almost 50 years. Which one?', a: 'Peanuts',
    more: 'Its creator, Charles M. Schulz, had died the night before.' },
  '2027-02-14': { kind: 'lie', person: 'Q635', name: 'Cleopatra', from: ['Cleopatra'], lie: 2,
    says: ['Her first language was Greek.', 'She is the only ruler in her family known to have learned Egyptian.', 'She was the first queen called Cleopatra.'],
    truth: 'She was Cleopatra VII.' },
  '2027-02-16': { kind: 'question', person: 'Q35064', from: ['Agatha Christie'],
    q: 'Which sport did Agatha Christie learn in Hawaii?', a: 'Surfing',
    more: 'She and her husband were among the first Britons to surf standing up. They stayed three extra months to practise.' },
  '2027-02-17': { kind: 'quote', person: 'Q7245', from: ['Mark Twain'],
    quote: 'I came in with ___ in 1835; it\'s coming again next year, and I expect to go out with it.',
    options: ['the circus', 'Halley\'s Comet', 'a flood'], right: 1, by: 'Mark Twain, 1909',
    more: 'He was right: he died in 1910, the year it came back.' },
  '2027-02-19': { kind: 'met', from: ['Ludwig van Beethoven', 'Abraham Lincoln'], yes: true, a: 'Yes, for 18 years.',
    people: [{ id: 'Q255', name: 'Beethoven', born: 1770, died: 1827 }, { id: 'Q91', name: 'Abraham Lincoln', born: 1809, died: 1865 }],
    more: 'Lincoln was 18 when Beethoven died in Vienna in 1827.' },
  '2027-02-20': { kind: 'date', year: 1962, person: 'Q182642', from: ['John Glenn'],
    q: 'John Glenn became the first American to orbit the Earth. How old was he on his last trip to space?', a: '77',
    more: 'He flew on the Space Shuttle Discovery in 1998, as a senator.' },
  '2027-02-21': { kind: 'lie', person: 'Q762', name: 'Leonardo da Vinci', from: ['Leonardo da Vinci'], lie: 0,
    says: ['He left hundreds of finished paintings.', 'He wrote most of his notes backwards.', 'He is said to have bought caged birds to free them.'],
    truth: 'Fewer than 25 major works are thought to be his, and some are unfinished.' },
};

export const article = (title) => `https://en.wikipedia.org/wiki/${title.replace(/ /g, '_').replace(/'/g, '%27')}`;
const shown = (title) => (title === 'IPhone (1st generation)' ? 'iPhone (1st generation)' : title);
export const credit = (x) => `From the Wikipedia article${x.from.length > 1 ? 's' : ''} ${x.from.map((t) => `“${shown(t)}”`).join(' and ')}, CC BY-SA 4.0`;
export const dateOf = (key, options) => new Date(`${key}T00:00:00Z`).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
export const filled = (x, word) => x.quote.replace('___', word);

// The day's extra post, or null: none that day, or it names someone who is still
// an answer that day or later.
export function extraFor(data, key) {
  const x = EXTRAS[key];
  if (!x || !data.schedule?.[key]) return null;
  const words = JSON.stringify(x);
  const coming = Object.entries(data.schedule).filter(([k]) => k >= key).flatMap(([, v]) => v.map((a) => a.answer));
  if (coming.some((id) => words.includes(data.byId.get(id)?.name) || words.includes(`"${id}"`))) return null;
  return { ...x, key, number: puzzleNumber(key), today: dailyPuzzle(data, key) };
}

export const LETTERS = ['A', 'B', 'C'];
const opening = (x) => ({
  question: () => `${x.q}\n\nComment your guess before you swipe.`,
  quote: () => `Finish the quote: ${x.options.map((o, i) => `${LETTERS[i]}) ${o}`).join(', ')}?\n\nComment A, B or C before you swipe.`,
  date: () => `On this day in ${x.year}. ${x.q}\n\nComment your guess before you swipe.`,
  lie: () => `Two of these about ${x.name} are true. One is a lie. Which one?\n\nComment 1, 2 or 3 before you swipe.`,
  met: () => `${x.people[0].name} and ${x.people[1].name}: were they ever alive at the same time?\n\nComment yes or no before you swipe, and send it to a friend who loves history.`,
}[x.kind]());

// "(puzzle #N)" is how the job knows that the day already has a post.
export const extraCaption = (x) => `${opening(x)}\n\nSource: Wikipedia, ${x.from.map((t) => `“${shown(t)}” (${article(t)})`).join(' and ')}, CC BY-SA 4.0.\n\nToday's three mystery people (puzzle #${x.number}): ${x.today.map((t) => t.category.name.replace(/ \(all\)$/, '')).join(', ')}. Link in bio.\n\n#trivia #didyouknow #history`;

export function extraAlts(x) {
  const first = {
    question: () => x.q,
    quote: () => `Finish the quote. “${filled(x, '(blank)')}” ${x.options.map((o, i) => `${LETTERS[i]}: ${o}`).join('. ')}.`,
    date: () => `${dateOf(x.key, { month: 'long', day: 'numeric' })}, ${x.year}. ${x.q}`,
    lie: () => `${x.name}: two truths and a lie. ${x.says.map((s, i) => `${i + 1}: ${s}`).join(' ')}`,
    met: () => `${x.people[0].name} and ${x.people[1].name}. Were they ever alive at the same time?`,
  }[x.kind]();
  const second = {
    question: () => `${x.a}. ${x.more}`,
    quote: () => `“${filled(x, x.options[x.right])}” ${x.by}. ${x.more}`,
    date: () => `${x.a} ${x.more}`,
    lie: () => `Number ${x.lie + 1} is the lie. ${x.truth}`,
    met: () => `${x.a} ${x.people.map((p) => `${p.name}, ${p.about ?? p.born} to ${p.died}`).join('. ')}. ${x.more}`,
  }[x.kind]();
  return [first, `${second} ${credit(x)}.`];
}
