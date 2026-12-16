-- A request's reply Claude prepared through the API when Beda asked for one (#1037, Beda 16-12): no reply is written by the app.
ALTER TABLE "Request" ADD COLUMN "reply" TEXT NOT NULL DEFAULT '';
