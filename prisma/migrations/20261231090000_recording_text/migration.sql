-- #673: the words a recording's rows were read from (a supervisor's message, a photo's caption). Expand only.
ALTER TABLE "TrackRecording" ADD COLUMN "text" TEXT;
