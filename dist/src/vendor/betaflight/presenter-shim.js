// The upstream parser calls this to rename debug fields for display in the
// viewer UI. Blackbox Doctor doesn't need friendly debug names, so it's a no-op.
export const FlightLogFieldPresenter = {
  adjustDebugDefsList() {},
};
