// The save file format lives in the shared session package (the LAN host writes the same files).
export { SAVE_FORMAT, SAVE_FILE_VERSION, headerOf, packSave, unpackSave } from '@nationbox/session';
export type { SaveHeader, SaveMeta, SavedRoom } from '@nationbox/session';
