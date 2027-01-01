/** True for a tag value that only says a dish has nothing of its group, such as Protein "none". */
export const isNoneName = (name: string): boolean => name.trim().toLowerCase() === 'none';
