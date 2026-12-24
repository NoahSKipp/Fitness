# Third-party notices

Anvil is an independent project. It is not affiliated with, endorsed by or sponsored by Hevy, Hevy Studios, or any other fitness app. Product names are used only to describe import compatibility.

## Software (runtime)
Direct dependencies are open-source packages installed from npm. Run `pnpm licenses list` in the repository for the exact, current list with licence texts. Notable ones: React, Vite, Tailwind CSS, Capacitor, Fastify, Drizzle ORM, Recharts, Radix UI (all MIT), and Zod (MIT).

## Fonts
- Figtree (SIL Open Font License 1.1), via `@fontsource-variable/figtree`
- Chakra Petch (SIL OFL 1.1), via `@fontsource/chakra-petch`
- JetBrains Mono (SIL OFL 1.1), via `@fontsource/jetbrains-mono`

## Illustrations
- Animals, vehicles and some landmarks on the share cards and in the year in review: Microsoft Fluent Emoji (flat), MIT Licence, Copyright (c) Microsoft Corporation, https://github.com/microsoft/fluentui-emoji
- Icons: Lucide (ISC)

## Data sources
- Open Food Facts: Open Database Licence (ODbL). Attribution required. Country sub-sites (for example de, es, fr) are used for region-aware search. Contributions made in the app ("community products") stay on your own server and are not uploaded to Open Food Facts.
- USDA FoodData Central: public domain (CC0).

## Exercise media
The Google Play build ships **without** remote exercise images or animations. The self-hosted build can load GIFs from community datasets (`ExerciseGymGifsDB`, `RepDB/exercise-dataset`) through jsDelivr. Their licences were not verified; confirm them, or replace the media with assets you own, before enabling that on a store build.
