// A browser may close a database under an open page: when the site's data is cleared, after a long sleep, or when its own
// storage has trouble. Whoever keeps a connection opens a new one then, so that nobody has to reload the page.
/** Tells when a connection is gone. Another page that needs the database for itself gets it. */
export function watchClosed(db,lost){db.onclose=()=>lost(db);db.onversionchange=()=>{db.close();lost(db);};return db;}
/** What a closed connection answers. Nothing was begun, so the same can be asked again of a new one. */
export const isClosed=e=>e?.name==='InvalidStateError';
