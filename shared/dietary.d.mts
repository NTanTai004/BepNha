export type DietaryGroup = 'fish'|'seafood'|'spicy';
export const DIETARY_GROUPS: DietaryGroup[];
export const GROUP_LABELS: Record<DietaryGroup,string>;
export function parseDietaryRestrictions(question:string):DietaryGroup[];
export function uniqueGroups(groups?: string[]):DietaryGroup[];
export function parseExactFoodRestrictions(question:string,foods:{id:string;name:string}[]):string[];
