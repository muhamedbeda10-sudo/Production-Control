# A changed plan file: the AI finds the columns, the code reads the figures

Beda, 10-12 (#248). Each monthly plan file (Transformers, Sub-Station, Meter Box) has a fixed reader that knows where the planning department keeps its columns. When a file is refused for its layout (a column moved or renamed, a title row added), the person can ask the AI for the columns: it sees the sheet's top rows only and answers which column letter holds each field and on which row the orders start. The server checks that map (every needed field, one column each, inside the sheet), the person sees it, and the same reader then reads every figure with it into the same review and Confirm as a usual file. No number passes through the model, so a misread can only put a figure in the wrong field, which the review shows; the AI read is counted like any other (AiUsage, the person's caps).

## Considered Options

- The AI reads the whole plan and returns the orders: rejected; a wrong quantity or MO from the model would look like the planner's, and every order would have to be checked by eye.
- Only fixed readers, a code change for every new layout: rejected; Beda wants to upload a changed file the same day.
