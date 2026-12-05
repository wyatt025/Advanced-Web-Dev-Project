# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

## Source organization

- `src/admin/` contains the admin components and their admin-specific styles.
  `src/admin/components/` contains forms, details, and dialogs used by those
  screens.
- `src/api/` contains API clients, including the payment and booking client.
- `src/utils/` contains shared display, screening, and username helpers used
  by both public pages and admin components.
- `tests/` contains frontend utility tests, which can be run from this
  folder with `node --test`.

The bring-ID notice appears for numeric age ratings of 18 or higher, including
`18`, `18+`, and `K-18`. Since the age-rating field is free text, other labels
such as `R`, `NC-17`, and `N/A` are not inferred to mean 18+. Use a supported
numeric rating when the notice is required. The current movie rating is used
on the movie page, ticket receipt, and account receipts.

Wheelchair spaces are selectable at the regular ticket price. Customers confirm
their need before selecting a space; companion seats are selected separately.
Wheelchair spaces share the existing hold, checkout and reservation flow and
count toward the six-seat customer limit. Their numbers follow the regular
seats and skip seat 13, and receipts label them as wheelchair spaces.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
