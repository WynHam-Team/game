export interface InviteLocale {
    question: (mention: string) => string;
    notYourChallenge: string;
    timeout: (username: string) => string;
    declined: (username: string) => string;
    accept: string;
    decline: string;
}

export interface DifficultyLocale {
    title: string;
    selectPrompt: string;
    notYourChoice: string;
    expired: string;
    starting: (label: string) => string;
    easy: string;
    normal: string;
    hard: string;
    impossible: string;
}

/* Game Locale */
export interface ManagerLocale {
    alreadyPlaying: string;
    selfPlay: string;
    cantPlayWithBot: string;
}

export interface TicTacToeLocale {
    title: string;
    inviteTitle: string;
    turn: (emoji: string, username: string) => string;
    win: (emoji: string, username: string) => string;
    draw: string;
    timeout: string;
    cellTaken: string;
    notYourTurn: string;
    notYourGame: string;
}

export interface Connect4Locale {
    title: string;
    inviteTitle: string;
    column: (n: number) => string;
    choosePlaceholder: string;
    firstTurn: (emoji: string, username: string, timestamp: string) => string;
    turn: (emoji: string, username: string, timestamp: string) => string;
    turnTimeout: (emoji: string, username: string, timestamp: string) => string;
    win: (emoji: string, username: string) => string;
    draw: string;
    timeout: string;
    cancelledBothMissed: string;
    notYourTurn: string;
    columnFull: string;
    notYourGame: string;
}

export interface RPSLocale {
    title: string;
    inviteTitle: string;
    rock: string;
    paper: string;
    scissors: string;
    makeChoice: string;
    notYourGame: string;
    alreadyChose: string;
    chose: (emoji: string, label: string) => string;
    waiting: (username: string) => string;
    tie: (reveal: string) => string;
    win: (username: string, reveal: string) => string;
    defaultWin: (username: string) => string;
    timeout: string;
}

export interface HangmanLocale {
    title: string;
    inviteTitle: string;
    words: readonly string[];
    notYourTurn: string;
    notYourGame: string;
    alreadyGuessed: (letter: string) => string;
    win: (username: string, word: string) => string;
    lose: (word: string) => string;
    turn: (username: string) => string;
    firstTurn: (username: string) => string;
    wrongLetters: (letters: string) => string;
    noWrongLetters: string;
    menuLettersAM: string;
    menuLettersNZ: string;
    guessButton: string;
    modalTitle: string;
    modalLabel: string;
    timeout: (word: string) => string;
}

export interface GameLocale {
    manager: ManagerLocale;
    invite: InviteLocale;
    difficulty: DifficultyLocale;
    tictactoe: TicTacToeLocale;
    connect4: Connect4Locale;
    rps: RPSLocale;
    hangman: HangmanLocale;
}
