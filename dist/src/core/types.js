// Shared types for Blackbox Doctor's analysis pipeline:
// raw log -> ParsedLog -> Flight -> Measurements -> Finding[] -> Report.
export const isError = (r) => "error" in r;
