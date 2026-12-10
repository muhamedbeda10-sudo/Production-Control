# The planner reads machines and the week's orders from the app

Formerly D084, D085, D087 and D162.

There is one app for the user: the planner's pages sit under `/planning` behind the app's login and in its menu (Planning, Administration), with the app's look and theme. The app owns the machine list (Plant setup) and the week's orders (Orders); the planner reads them over HTTP with `PLANNING_SHARED_KEY` and keeps only machine capacity in its library. Its own copies are an offline fallback, labelled as such.

## Considered Options

- Two apps with two menus and their own machine lists: rejected, the same machine was edited in two places.
