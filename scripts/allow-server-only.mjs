// Lets a script run the server's own reads: `server-only` refuses any import outside a server component, a script's too.
// Used with `tsx --import`; the app never loads it.
import Module from "node:module";

const load = Module._load;
Module._load = function (request, ...rest) { return request === "server-only" ? {} : load.call(this, request, ...rest); };
