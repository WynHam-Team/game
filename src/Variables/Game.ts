export const LETTERS_AM = "ABCDEFGHIJKLM";
export const LETTERS_NZ = "NOPQRSTUVWXYZ";

export const HANGMAN_STAGES = [
    "```\n  +---+\n  |   |\n      |\n      |\n      |\n      |\n=========```", // 0 — potence
    "```\n  +---+\n  |   |\n  O   |\n      |\n      |\n      |\n=========```", // 1 — tête
    "```\n  +---+\n  |   |\n  O   |\n  |   |\n      |\n      |\n=========```", // 2 — torso
    "```\n  +---+\n  |   |\n  O   |\n /|   |\n      |\n      |\n=========```", // 3 — bras gauche
    "```\n  +---+\n  |   |\n  O   |\n /|\\  |\n      |\n      |\n=========```", // 4 — bras droit
    "```\n  +---+\n  |   |\n  O   |\n /|\\  |\n /    |\n      |\n=========```", // 5 — jambe gauche
    "```\n  +---+\n  |   |\n  O   |\n /|\\  |\n / \\  |\n      |\n=========```", // 6 — jambe droite
    "```\n  +---+\n  |   |\n  O   |\n /|\\  |\n / \\  |\n |    |\n=========```", // 7 — pied gauche
    "```\n  +---+\n  |   |\n  O   |\n /|\\  |\n / \\  |\n |  | |\n=========```", // 8 — pied droit
    "```\n  +---+\n  |   |\n  X   |\n /|\\  |\n / \\  |\n |  | |\n=========  DEAD```", // 9 — mort (O → X)
] as const;

export const WORDS = [
    "MAISON",
    "JARDIN",
    "VOITURE",
    "MUSIQUE",
    "SOLEIL",
    "MONTAGNE",
    "RIVIERE",
    "PLAGE",
    "CHOCOLAT",
    "FROMAGE",
    "BOULANGER",
    "POISSON",
    "ELEPHANT",
    "GIRAFE",
    "PAPILLON",
    "FLEUR",
    "FORET",
    "NUAGE",
    "ETOILE",
    "PLANETE",
    "DRAGON",
    "CHEVALIER",
    "PRINCESSE",
    "CHATEAU",
    "TRESOR",
    "AVENTURE",
    "ORDINATEUR",
    "TELEPHONE",
    "INTERNET",
    "CLAVIER",
    "GUITARE",
    "PIANO",
    "CROCODILE",
    "SERPENT",
    "PERROQUET",
    "DAUPHIN",
    "BALEINE",
    "BAGUETTE",
    "CROISSANT",
    "CHAMPIGNON",
    "CITRON",
    "FOOTBALL",
    "NATATION",
    "ESCALADE",
    "CYCLISME",
    "MYSTERE",
    "FANTOME",
    "PIRATE",
    "NINJA",
    "GALAXIE",
    "COMETE",
    "VOLCAN",
    "REQUIN",
    "PANTHER",
    "RENARD",
    "HIBOU",
    "TORTUE",
    "LICORNE",
    "VAMPIRE",
    "SORCIER",
    "DETECTIVE",
    "ALCHIMISTE",
    "BIBLIOTHEQUE",
    "CARTOGRAPHIE",
] as const;
