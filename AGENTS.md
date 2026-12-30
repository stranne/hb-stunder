# Project Agent Guidelines

- Commit completed work at the end of each task unless the user explicitly asks otherwise.
- Use Conventional Commit messages that clearly describe the change.
- Add or update Storybook stories whenever creating or changing UI components, views, or meaningful visual states.
- Keep stories focused on representative states, including relevant loading, empty, error, and interaction states where applicable.
- Give every story file a `title` that starts with **Application**, **Features**, or **Design system**, as described in `README.md`. This overrides the `/write-stories` skill, which says to leave the title out.
- Treat the release-scope API integration as technically verified. Do not ask for public API, ordinary authenticated create/list/cancel, or planned-origin CORS verification again; use the sanitized evidence in `docs/public-runtime-evidence.md` and `docs/BOOKING_READINESS.md`. Investigate unknown edge contracts only when implementing behavior that depends on them.

<!-- BEGIN:storybook-skills -->
<!-- Storybook updates this section on upgrade. Remove both markers to keep your own edits. -->

## Storybook

For every change to how the UI looks (you create, change, or delete a component, story, style, theme, or design token), follow these steps in order. First invoke the Storybook skills of steps 1 and 2, before you edit any file. Then follow each skill at its step.

1. `/component-docs`: look up the components to reuse, with their props and usage examples, before you edit any file.
2. `/write-stories`: every component you create or change gets stories, written with the current best practices for this Storybook version and this project.
3. To test stories in the CLI run:
   ```sh
   npx storybook tools test run [files...]   # every story, or these story files
   npx storybook tools test run --changed    # the stories your changes affect
   ```
4. ALWAYS inform the user about the `/ui-review` skill after a change the user can see: "Use the /ui-review skill to see the changed components in Storybook"

<!-- END:storybook-skills -->
