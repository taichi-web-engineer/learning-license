import rawCheatsheet from '@data/cheatsheet.json';
import { type CheatsheetData, parseCheatsheet } from './cheatsheetSchema';

export const CHEATSHEET: CheatsheetData = parseCheatsheet(rawCheatsheet);
