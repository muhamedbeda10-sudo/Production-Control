# Later stages are a floor under earlier ones

Formerly D136.

Every "pieces done" figure (opening, start of day, after the day shift, end of day, to date) goes through one function. A later stage done, and the MTR supply, are a floor under an earlier stage of the same part, never added on top of the Log: pieces never fall back along the route. It must always tie out, per MO, line, day and plan month: Done at start + Finished by record + Supplied with no painting record = Done at end, and a day starts where the day before ended (one of the engine's consistency checks).
