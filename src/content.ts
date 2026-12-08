import type { DailyMode, Locale } from "@/engine/types";

export type PlayableMode = Extract<DailyMode, "hotcold" | "flag">;

export const ROUTES: Record<Locale, { lobby: string } & Record<PlayableMode, string>> = {
  pt: { lobby: "/", hotcold: "/quente-frio", flag: "/bandeira" },
  en: { lobby: "/en", hotcold: "/en/hot-cold", flag: "/en/flag" },
};

/** Base of the shared result pages: `${RESULT_ROUTE[locale]}/${code}`. */
export const RESULT_ROUTE: Record<Locale, string> = { pt: "/r", en: "/en/r" };

const pt = {
  htmlLang: "pt-BR",
  tagline: "Um jogo de geografia que lembra do que você não sabe.",
  description:
    "Desafios diários de geografia por localização e bandeira, em português e inglês. Cada rodada termina com a ficha do país.",
  otherLocale: "English",
  otherLocaleLabel: "Read in English",
  theme: { toDark: "Usar tema escuro", toLight: "Usar tema claro" },
  home: "Início",
  today: (n: number, date: string) => `Desafio nº ${n} · ${date}`,
  dayTurns: "O desafio muda à meia-noite de Brasília.",
  modes: {
    hotcold: {
      name: "Quente ou frio",
      blurb: "Chute países e o globo diz se você está esquentando. Sem limite de palpites.",
    },
    flag: {
      name: "Bandeira",
      blurb: "A bandeira aparece aos poucos: um pedaço a cada erro, seis chances.",
    },
  },
  card: {
    play: "Jogar o desafio de hoje",
    resume: (n: number) => `Continuar · ${n} ${n === 1 ? "palpite" : "palpites"}`,
    won: (n: number) => `Resolvido em ${n} ${n === 1 ? "palpite" : "palpites"}`,
    lost: "Não foi hoje. Veja a ficha do país",
    stats: (won: number, played: number) => (played ? `${won} de ${played} vencidos` : "Nenhum jogado ainda"),
  },
  streak: {
    title: "Sequência",
    days: (n: number) => (n === 1 ? "1 dia" : `${n} dias`),
    best: (n: number) => `Recorde: ${n === 1 ? "1 dia" : `${n} dias`}`,
    empty: "Vença um desafio para começar sua sequência.",
  },
  guess: {
    label: "Seu palpite",
    placeholder: "Digite um país",
    submit: "Chutar",
    unknown: "Não achei esse país. Escolha um nome da lista.",
    repeated: "Você já chutou esse país.",
    suggestions: "Sugestões",
  },
  hotcold: {
    intro: "Encontre o país secreto. Cada palpite ganha a cor da distância até ele.",
    empty: "Seu primeiro palpite aparece aqui e no globo.",
    closest: "Mais perto primeiro",
    neighbour: "faz fronteira",
    km: (km: string) => `${km} km`,
    legendCold: "frio",
    legendHot: "quente",
    giveUp: "Desistir e ver a resposta",
    globeLabel: (n: number) =>
      n ? `Globo com ${n} ${n === 1 ? "país chutado" : "países chutados"} coloridos pela distância` : "Globo terrestre",
  },
  flag: {
    intro: "Que país tem esta bandeira? Cada erro mostra mais um pedaço.",
    left: (n: number) => `${n} ${n === 1 ? "chance restante" : "chances restantes"}`,
    alt: "Bandeira parcialmente coberta",
    altFull: (name: string) => `Bandeira de ${name}`,
    direction: (km: string, dir: string) => `${km} km, siga para ${dir}`,
    empty: "Seus palpites aparecem aqui, com a distância e a direção do país certo.",
  },
  compass: { N: "norte", NE: "nordeste", E: "leste", SE: "sudeste", S: "sul", SW: "sudoeste", W: "oeste", NW: "noroeste" },
  globe: {
    zoomIn: "Aproximar",
    zoomOut: "Afastar",
    hint: "Arraste para girar e clique num país para ver o nome. Pelo teclado, use as setas e + ou −.",
    loading: "Carregando o globo…",
  },
  result: {
    won: "Acertou!",
    lost: "Era este país.",
    guesses: (n: number) => `${n} ${n === 1 ? "palpite" : "palpites"}`,
    score: (n: number) => `${n} pontos`,
    share: "Compartilhar resultado",
    copied: "Resultado copiado",
    next: "Próximo desafio em",
    back: "Voltar ao início",
  },
  shared: {
    kicker: "Resultado compartilhado",
    title: (n: number, mode: string) => `Geolarium nº ${n} · ${mode}`,
    won: (n: number) => `Acertou em ${n} ${n === 1 ? "palpite" : "palpites"}`,
    lost: (n: number) => `Não foi dessa vez · ${n} ${n === 1 ? "palpite" : "palpites"}`,
    invite: "Consegue fazer melhor? O desafio do dia é o mesmo para todo mundo.",
    play: "Jogar o desafio de hoje",
    lobby: "Ver os modos",
    gridLabel: (n: number) => `Grade de ${n} ${n === 1 ? "palpite" : "palpites"}, do frio ao quente`,
  },
  fact: {
    title: "Ficha do país",
    capital: "Capital",
    region: "Região",
    area: "Área",
    languages: "Idiomas",
    currencies: "Moedas",
    neighbours: "Vizinhos",
    noNeighbours: "Nenhum por terra",
    landlocked: "Sem saída para o mar.",
    more: "Ler mais na Wikipédia",
    wiki: "pt",
  },
  footer: {
    borders: "Fronteiras de referência do Natural Earth, não posição política.",
    credits: "Dados: world-countries (ODbL), Natural Earth, flag-icons (MIT).",
  },
  loading: "Carregando…",
};

export type Content = typeof pt;

const en: Content = {
  htmlLang: "en",
  tagline: "A geography game that remembers what you don't know.",
  description:
    "Daily geography challenges by location and flag, in English and Portuguese. Every round ends with a country fact sheet.",
  otherLocale: "Português",
  otherLocaleLabel: "Ler em português",
  theme: { toDark: "Use dark theme", toLight: "Use light theme" },
  home: "Home",
  today: (n, date) => `Challenge #${n} · ${date}`,
  dayTurns: "The challenge changes at midnight, Brasília time.",
  modes: {
    hotcold: {
      name: "Hot or cold",
      blurb: "Guess countries and the globe tells you when you're getting warmer. No guess limit.",
    },
    flag: {
      name: "Flag",
      blurb: "The flag shows up bit by bit: one more piece per miss, six chances.",
    },
  },
  card: {
    play: "Play today's challenge",
    resume: (n) => `Continue · ${n} ${n === 1 ? "guess" : "guesses"}`,
    won: (n) => `Solved in ${n} ${n === 1 ? "guess" : "guesses"}`,
    lost: "Not today. See the country sheet",
    stats: (won, played) => (played ? `${won} of ${played} won` : "None played yet"),
  },
  streak: {
    title: "Streak",
    days: (n) => (n === 1 ? "1 day" : `${n} days`),
    best: (n) => `Best: ${n === 1 ? "1 day" : `${n} days`}`,
    empty: "Win a challenge to start your streak.",
  },
  guess: {
    label: "Your guess",
    placeholder: "Type a country",
    submit: "Guess",
    unknown: "No country by that name. Pick one from the list.",
    repeated: "You already guessed that country.",
    suggestions: "Suggestions",
  },
  hotcold: {
    intro: "Find the secret country. Each guess takes the colour of its distance to it.",
    empty: "Your first guess shows up here and on the globe.",
    closest: "Closest first",
    neighbour: "shares a border",
    km: (km) => `${km} km`,
    legendCold: "cold",
    legendHot: "hot",
    giveUp: "Give up and see the answer",
    globeLabel: (n) =>
      n ? `Globe with ${n} guessed ${n === 1 ? "country" : "countries"} coloured by distance` : "Globe",
  },
  flag: {
    intro: "Which country flies this flag? Each miss shows one more piece.",
    left: (n) => `${n} ${n === 1 ? "chance" : "chances"} left`,
    alt: "Partly covered flag",
    altFull: (name) => `Flag of ${name}`,
    direction: (km, dir) => `${km} km, head ${dir}`,
    empty: "Your guesses show up here, with the distance and direction to the right country.",
  },
  compass: { N: "north", NE: "north-east", E: "east", SE: "south-east", S: "south", SW: "south-west", W: "west", NW: "north-west" },
  globe: {
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    hint: "Drag to spin and click a country to see its name. On a keyboard, use the arrow keys and + or −.",
    loading: "Loading the globe…",
  },
  result: {
    won: "You got it!",
    lost: "It was this country.",
    guesses: (n) => `${n} ${n === 1 ? "guess" : "guesses"}`,
    score: (n) => `${n} points`,
    share: "Share result",
    copied: "Result copied",
    next: "Next challenge in",
    back: "Back to home",
  },
  shared: {
    kicker: "Shared result",
    title: (n, mode) => `Geolarium #${n} · ${mode}`,
    won: (n) => `Solved in ${n} ${n === 1 ? "guess" : "guesses"}`,
    lost: (n) => `Not this time · ${n} ${n === 1 ? "guess" : "guesses"}`,
    invite: "Can you do better? Everyone gets the same challenge each day.",
    play: "Play today's challenge",
    lobby: "See the modes",
    gridLabel: (n) => `Grid of ${n} ${n === 1 ? "guess" : "guesses"}, from cold to hot`,
  },
  fact: {
    title: "Country sheet",
    capital: "Capital",
    region: "Region",
    area: "Area",
    languages: "Languages",
    currencies: "Currencies",
    neighbours: "Neighbours",
    noNeighbours: "None by land",
    landlocked: "Landlocked.",
    more: "Read more on Wikipedia",
    wiki: "en",
  },
  footer: {
    borders: "Reference borders from Natural Earth, not a political position.",
    credits: "Data: world-countries (ODbL), Natural Earth, flag-icons (MIT).",
  },
  loading: "Loading…",
};

export const CONTENT: Record<Locale, Content> = { pt, en };

/** Region and subregion names as the dataset spells them, in Portuguese. */
export const REGION_PT: Record<string, string> = {
  Africa: "África",
  Americas: "Américas",
  Asia: "Ásia",
  Europe: "Europa",
  Oceania: "Oceania",
  Antarctic: "Antártida",
  "Northern Africa": "Norte da África",
  "Eastern Africa": "África Oriental",
  "Middle Africa": "África Central",
  "Southern Africa": "África Austral",
  "Western Africa": "África Ocidental",
  Caribbean: "Caribe",
  "Central America": "América Central",
  "South America": "América do Sul",
  "North America": "América do Norte",
  "Central Asia": "Ásia Central",
  "Eastern Asia": "Leste Asiático",
  "South-Eastern Asia": "Sudeste Asiático",
  "Southern Asia": "Sul da Ásia",
  "Western Asia": "Oriente Médio",
  "Eastern Europe": "Europa Oriental",
  "Northern Europe": "Norte da Europa",
  "Southern Europe": "Sul da Europa",
  "Western Europe": "Europa Ocidental",
  "Central Europe": "Europa Central",
  "Southeast Europe": "Sudeste da Europa",
  "Australia and New Zealand": "Austrália e Nova Zelândia",
  Melanesia: "Melanésia",
  Micronesia: "Micronésia",
  Polynesia: "Polinésia",
};
