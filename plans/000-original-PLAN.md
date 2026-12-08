# Architektur- und Meilensteinplan: Parrot Flight

## Zielsetzung & Kontext

Basierend auf der \[SPEC.md\](file:///home/antigravity/rsnitsch/parrot-flight/SPEC.md) entsteht **Parrot Flight** – ein
kinderfreundliches, farbenfrohes 3D-Vogelflug-Spiel im Browser auf Basis von **Vite, TypeScript und Three.js**. Alle
3D-Modelle, Texturen, Animationen und Sounds werden **zu 100 % prozedural im Code** generiert, sodass das Projekt ohne
externe Asset-Pipeline sofort lauffähig ist und konstant **60 FPS unter Chrome (1080p)** erreicht.

## User Review Required

> [!IMPORTANT] **Vorgehen nach deiner Freigabe:**
>
> 1. Direkt nach Freigabe dieses Plans wird er unverändert bzw. mit deinem Feedback als `PLAN.md` im
>    Repository-Hauptverzeichnis (`/home/antigravity/rsnitsch/parrot-flight/PLAN.md`) gespeichert, sodass er über Git
>    versioniert bleibt.
> 1. Gemäß deiner Anweisung („Schreibe noch keinen Code“ sowie dem Meilenstein-Prinzip in
>    \[SPEC.md\](file:///home/antigravity/rsnitsch/parrot-flight/SPEC.md#L28-L35)) schreibe ich bei der reinen
>    Planfreigabe zunächst **nur die `PLAN.md`** (optional inkl. Commit/Push). Falls du möchtest, dass ich im selben Zug
>    direkt **Meilenstein 1** implementiere, gib mir bei der Freigabe einfach kurz Bescheid. Danach stoppe ich
>    verbindlich nach jedem einzelnen Meilenstein für deinen lokalen Controller-Test.

Festgelegte Design-Entscheidungen aus der Vorabstimmung:

- **Linker Stick Y-Achse:** Standardmäßig **direkt / kinderfreundlich** (*Stick hoch = Steigen, Stick runter = Sinken*),
  ergänzt um eine jederzeit umschaltbare **Y-Achsen-Invertierung** (Controller-Shortcut + Menü/Overlay, gespeichert in
  `localStorage`).
- **Sammelobjekte (Meilenstein 3):** **Kombination** aus schwebenden **goldenen Durchflugringen** entlang schöner
  Flugrouten und **tropischen Früchten** nahe Baumkronen und Flussufern, ausgewiesen im HUD.
- **Qualitätssicherung:** Schlanke **Vitest-Unit-Tests** für reine Logikmodule (Deadzone/Input-Normalisierung,
  Arcade-Flugphysik, Höhenfeld- & Abprall-Mathematik) zusätzlich zum TypeScript-Build-Check und deinen manuellen
  Controller-Tests.
- **Code-Sprache:** Sämtliche Bezeichner und **alle Code-Kommentare konsequent auf Englisch**
  (\[SPEC.md\](file:///home/antigravity/rsnitsch/parrot-flight/SPEC.md#L9)).

______________________________________________________________________

## Systemarchitektur & Modulgrenzen

Die Codebasis folgt strikt der in \[SPEC.md\](file:///home/antigravity/rsnitsch/parrot-flight/SPEC.md#L7-L9) geforderten
Sechs-Modul-Architektur. Um saubere Testbarkeit und lose Kopplung zu garantieren, sind `src/input/` und
`src/flightPhysics/` frei von direkten `THREE.Scene`-Abhängigkeiten.

```mermaid
flowchart TB
    Main["src/main.ts (Bootstrap & Lifecycle)"]

    subgraph InputMod["src/input/"]
        GP["GamepadReader (Xbox Standard Mapping)"]
        KB["KeyboardReader (WASD / Arrows / Space)"]
        IM["InputManager (Merge, Radial Deadzone, Y-Invert)"]
        GP --> IM
        KB --> IM
    end

    subgraph PhysicsMod["src/flightPhysics/"]
        FC["FlightConfig (Speed, Lift, Species Presets)"]
        FD["FlightDynamics (Arcade Lift, Bank, Auto-Level)"]
        CR["CollisionResolver (Soft Bounce, Grace Timer)"]
        FC --> FD
        FD --> CR
    end

    subgraph WorldMod["src/world/"]
        BM["BiomeDefinition & BiomeRegistry"]
        JT["JungleTerrain (FBM Hills, River Valley, Height Query)"]
        RW["RiverWater (Animated Water Ribbon)"]
        IF["InstancedFoliage (InstancedMesh Trees/Bushes + Spatial Grid)"]
        AT["Atmosphere (Tropical Sun, Sky Dome, Distance Fog)"]
        BM --> JT
        BM --> IF
        BM --> AT
    end

    subgraph EntitiesMod["src/entities/"]
        PP["ProceduralBird (Macaw, Toucan, Cockatoo Factory)"]
        WA["WingAnimator (Flap Impulse, Cruise Beat, Dive Glide)"]
        CM["CollectiblesManager (Golden Rings & Tropical Fruits)"]
        PP --> WA
    end

    subgraph EngineMod["src/engine/"]
        GL["GameLoop (Fixed 60Hz Step + Render Interpolation)"]
        RD["Renderer (WebGLRenderer, Shadow Follow, Perf Info)"]
        CAM["FollowCamera (Smooth Damp + Right-Stick Orbit & Recenter)"]
        PT["ProceduralTextures (Canvas/Data Textures)"]
        AU["AudioSystem (Web Audio Synthesizer)"]
    end

    subgraph UIMod["src/ui/"]
        DBG["InputDebugOverlay (Sticks, Deadzone, FPS, Draw Calls)"]
        HUD["HudOverlay (Ring/Fruit Counters, Controls Hint)"]
        BSM["BirdSelectMenu (Controller-Navigable Species Picker)"]
    end

    Main --> GL
    GL --> IM
    IM --> FD
    JT --> CR
    IF --> CR
    CR --> PP
    CR --> CAM
    CR --> AU
    IM --> CAM
    CR --> CM
    IM --> DBG
    CM --> HUD
    IM --> BSM
    BSM --> PP
    RD --> GL
```

### Datenfluss eines Simulations-Ticks (60 Hz Fixed Timestep)

```mermaid
sequenceDiagram
    participant Loop as GameLoop
    participant Input as InputManager
    participant Phys as FlightDynamics & CollisionResolver
    participant World as World (Terrain / SpatialGrid / Collectibles)
    participant Bird as ProceduralBird & WingAnimator
    participant Cam as FollowCamera
    participant UI as UI & AudioSystem

    Loop->>Input: poll(dt)
    Input-->>Loop: FlightInputState (sticks, flapJustPressed, cameraOrbit)
    Loop->>Phys: step(state, input, dtFixed)
    Phys->>World: sampleHeight(x, z) & queryTreeColliders(pos, radius)
    World-->>Phys: Ground/Water Contact + Nearby Tree Capsules
    Phys-->>Loop: Updated FlightState + CollisionEvents
    Loop->>World: checkCollectibles(birdPos, pickupRadius)
    World-->>UI: PickupEvent (ring / fruit) + Sound Trigger
    Loop->>Bird: syncTransform(state) & updateWings(state, input, dt)
    Loop->>Cam: update(state, input.cameraOrbit, terrainHeight, dt)
    Loop->>UI: updateDebug(input, perf) & updateHud(score)
```

______________________________________________________________________

## Geplante Verzeichnis- und Dateistruktur (Zielbild über M1–M4)

Alle Dateien liegen strikt innerhalb der sechs spezifizierten Domänenordner unter `src/` (plus Einstiegspunkt
`src/main.ts` und Unit-Tests unter `src/**/__tests__/`):

```text
parrot-flight/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── SPEC.md
├── PLAN.md                                    # Gespeicherter Architektur- & Meilensteinplan
└── src/
    ├── main.ts                                # App bootstrap & wiring
    ├── engine/
    │   ├── GameLoop.ts                        # Fixed-step accumulator + render loop + FPS stats
    │   ├── Renderer.ts                        # WebGLRenderer, tone mapping, sun shadow frustum
    │   ├── FollowCamera.ts                    # Smooth 3rd-person follow + right-stick orbit/recenter
    │   ├── ProceduralTextures.ts              # In-memory CanvasTexture/DataTexture helpers
    │   └── AudioSystem.ts                     # [M4] Web Audio procedural SFX & jungle ambience
    ├── input/
    │   ├── InputTypes.ts                      # FlightInputState & InputConfig interfaces
    │   ├── deadzone.ts                        # Pure radial & axial deadzone math (default 0.15)
    │   ├── GamepadReader.ts                   # HTML5 Gamepad API polling (Xbox standard mapping)
    │   ├── KeyboardReader.ts                  # WASD / Arrow keys + Space + camera/invert keys
    │   ├── InputManager.ts                    # Device auto-switch, Y-invert, edge detection
    │   └── __tests__/
    │       └── deadzone.test.ts               # [M1] Vitest tests for radial deadzone & mapping
    ├── flightPhysics/
    │   ├── FlightConfig.ts                    # Tunable arcade flight constants & species modifiers
    │   ├── FlightState.ts                     # Position, velocity, yaw/pitch/roll, flap timers
    │   ├── FlightDynamics.ts                  # No-stall lift, bank-to-turn, flap boost, auto-level
    │   ├── CollisionResolver.ts               # Soft bounce against terrain, water & tree colliders
    │   └── __tests__/
    │       ├── FlightDynamics.test.ts         # [M2] Vitest tests (no stall, flap lift, auto-level)
    │       └── CollisionResolver.test.ts      # [M3] Vitest tests (soft upward bounce, grace timer)
    ├── entities/
    │   ├── PlaceholderCraft.ts                # [M1] Oriented low-poly test glider (replaced in M2)
    │   ├── CollectiblesManager.ts             # [M3] Golden rings & tropical fruits + pickup FX
    │   └── birds/
    │       ├── BirdSpecies.ts                 # [M2/M4] Species configs (Macaw, Toucan, Cockatoo)
    │       ├── ProceduralBird.ts              # [M2/M4] Procedural geometry rig & feather palettes
    │       └── WingAnimator.ts                # [M2] Flap cycle, cruise beat & dive glide pose
    ├── world/
    │   ├── TestArena.ts                       # [M1] Checkerboard ground + reference pillars
    │   ├── SeededNoise.ts                     # [M3] Deterministic PRNG + 2D Simplex/FBM noise
    │   ├── BiomeDefinition.ts                 # [M3/M4] Data contract & registry for biomes
    │   ├── JungleBiome.ts                     # [M3/M4] Jungle preset (colors, fog, flora rules)
    │   ├── JungleTerrain.ts                   # [M3] Vertex-colored hill mesh + carved river valley
    │   ├── RiverWater.ts                      # [M3] Procedural turquoise river with animated ripples
    │   ├── InstancedFoliage.ts                # [M3] InstancedMesh trunks/crowns/rocks + SpatialGrid
    │   ├── Atmosphere.ts                      # [M3] Sky dome, tropical lighting & distance fog
    │   └── __tests__/
    │       └── JungleTerrain.test.ts          # [M3] Vitest tests for height interpolation & river bed
    └── ui/
        ├── InputDebugOverlay.ts               # [M1] Stick visualizer, raw/filtered axes, FPS, calls
        ├── HudOverlay.ts                      # [M3] Ring & fruit counters, pickup pop, Y-invert badge
        └── BirdSelectMenu.ts                  # [M4] Controller-navigable bird & biome-ready menu
```

______________________________________________________________________

## Technische Kernkonzepte im Detail

### 1. Controller- & Tastatur-Steuerung (`src/input/`)

- **Radiale Deadzone (`0.15`):** Statt jede Achse isoliert abzuschneiden (was zu einem „Achsen-Einrasten“ bei
  Diagonalbewegungen führt), wird der 2D-Stick-Vektor radial ausgewertet und oberhalb der Schwelle kontinuierlich von
  `[0.15, 1.0]` auf `[0.0, 1.0]` skaliert:

```typescript
// Pure radial deadzone with smooth rescaling to avoid threshold jumps
export function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  deadzone = 0.15,
): { x: number; y: number; magnitude: number } {
  const length = Math.hypot(rawX, rawY);
  if (length <= deadzone) {
    return { x: 0, y: 0, magnitude: 0 };
  }
  const clampedLength = Math.min(length, 1);
  const normalized = (clampedLength - deadzone) / (1 - deadzone);
  const scale = normalized / length;
  return { x: rawX * scale, y: rawY * scale, magnitude: normalized };
}
```

- **Xbox Wireless Controller Mapping (`mapping === "standard"`):**
  - `axes[0]` (Linker Stick X): Gieren & sichtbares Hineinlegen in die Kurve (Roll/Bank).
  - `axes[1]` (Linker Stick Y): Steigen/Sinken. Standard: `stickUp = -axes[1] > 0` führt zum **Steigen**
    (kinderfreundlich). Optional per `Y`-Button (Button `3`) oder Taste `V` invertierbar.
  - `buttons[0]` (`A`) **oder** `buttons[7]` (`RT`, analoger Trigger ab Schwellwert `0.25`): Flügelschlag-Impuls
    (`flapJustPressed` bei steigender Flanke; analoger `RT`-Wert moduliert zusätzlich leicht die Schlagkraft).
  - `axes[2]`, `axes[3]` (Rechter Stick X/Y): Freie Orbit-Kamera um den Vogel (`±135°` Azimut, `-25°..+55°` Elevation).
    Nach Loslassen des Sticks (innerhalb der Deadzone) gleitet der Offset nach einer kurzen Haltezeit (`~0.5 s`)
    exponentiell gedämpft zurück auf `0`, sodass die Kamera sanft hinter den Vogel einschwenkt.
- **Tastatur-Fallback:**
  - `W` / `ArrowUp` (Steigen), `S` / `ArrowDown` (Sinken), `A` / `ArrowLeft` (Links), `D` / `ArrowRight` (Rechts),
    `Space` (Flügelschlag), `J`/`L`/`I`/`K` oder `Q`/`E` (optionale Kamera-Umschau), `V` (Y-Achse invertieren), `F3`
    (Debug-Overlay ein-/ausblenden).

______________________________________________________________________

### 2. Kinderfreundliche Arcade-Flugphysik & Sanfter Abprall (`src/flightPhysics/`)

- **Garantiert kein Strömungsabriss (No Stall):**
  - Die Vorwärtsgeschwindigkeit `speed` wird stets im Bereich `[minSpeed, maxSpeed]` gehalten (`minSpeed > 0`, z. B.
    `9 m/s`, `cruiseSpeed = 14 m/s`, `maxSpeed = 24 m/s`). Selbst bei steilem Steigflug fällt der Vogel niemals unter
    `minSpeed` oder kippt unkontrolliert ab.
- **Auto-Leveling & Organisches Fluggefühl:**
  - Zentriert das Kind den linken Stick, rollt der Papagei sanft in die Horizontale zurück (`roll -> 0`) und geht in
    einen leichten, stabilen Gleitwinkel über.
  - Im Sinkflug gewinnt der Vogel leicht an Schwung (`diveAcceleration`), im Steigflug baut sich
    Überschussgeschwindigkeit weich Richtung `cruiseSpeed` ab.
  - Ein **Flügelschlag** (`A` / `RT` / `Space`, Cooldown `~0.22 s`) gibt unmittelbaren vertikalen Auftrieb plus einen
    spürbaren Vorwärts-Boost.
- **Sanfter Kollisions-Abprall (`CollisionResolver`):**
  - Kein „Game Over“, kein Steckenbleiben: Berührt die Bounding-Sphere des Vogels (`radius ≈ 0.9 m`) das Terrain, die
    Wasseroberfläche oder ein Baum-Kollisionsvolumen (Stamm-Zylinder + Kronen-Sphäre aus dem `SpatialGrid`), wird der
    Geschwindigkeitsvektor an der Kontaktnormale reflektiert, wobei die Normale stets nach oben vorgespannt wird
    (`normal.y = Math.max(normal.y, 0.6)`).
  - Gleichzeitig wird ein starkes Abwärts-Nicken sofort auf einen leichten Steigwinkel (`pitch >= +8°`) korrigiert und
    ein kurzes `bounceGraceTimer`-Fenster (`0.25 s`) gesetzt, damit der Vogel sauber und frustfrei weiterfliegt.

______________________________________________________________________

### 3. Performance-Architektur für stabile 60 FPS (`SPEC.md` §1)

> [!TIP] **Draw-Call- & Speicher-Budget (1080p Chrome unter Windows):**
>
> - **Ziel-Budget:** `< 35` Draw-Calls pro Frame für die gesamte Dschungel-Szene.
> - **Zwingendes `THREE.InstancedMesh`:** Alle wiederkehrenden Weltobjekte – Baumstämme, mehrstufige
>   Regenwald-/Palmenkronen, Büsche/Farne, Flusssteine sowie Sammelobjekt-Batches – werden über wenige
>   `InstancedMesh`-Instanzen mit `setMatrixAt` und `setColorAt` (für natürliche Farbvarianz) gerendert.
> - **Zero-Allocation Hot Loop:** Im 60-Hz-Update werden keine temporären `new THREE.Vector3()` / `Quaternion()` /
>   `Matrix4()` erzeugt, sondern vorallokierte Scratch-Objekte wiederverwendet, um Garbage-Collection-Ruckler komplett
>   zu vermeiden.
> - **O(1) Kollisions-Broadphase:** Bäume werden beim Weltaufbau in ein gleichmäßiges 2D-Zellenraster (`SpatialGrid`,
>   Zellgröße `16m x 16m`) eingetragen; pro Physik-Tick werden nur die 9 Nachbarzellen um den Vogel geprüft.
> - **Schatten-Optimierung:** Eine einzige mitwandernde `DirectionalLight`-Shadow-Map (`1024x1024` oder `2048x2048`,
>   enges Kamera-Frustum von `±45m` um den Vogel) liefert knackige Schatten bei minimaler GPU-Last; `pixelRatio` wird
>   auf `Math.min(window.devicePixelRatio, 2)` begrenzt.

______________________________________________________________________

## Die 4 testbaren Meilensteine (Phasenplan)

> [!WARNING] **Strikter Ablauf pro Meilenstein:** Nach Freigabe wird immer **exakt ein Meilenstein** umgesetzt, per
> `npm run test` und `npm run build` verifiziert und anschließend **gestoppt**, damit du das Verhalten lokal mit deinem
> Xbox Wireless Controller in Chrome testen und abnehmen kannst.

______________________________________________________________________

### Meilenstein 1: Grundgerüst & Input

**Ziel:** Sofort startbares Vite/TypeScript/Three.js-Projekt mit stabiler 60-FPS-Loop, Orientierungs-Testfläche,
steuerbarem Platzhalter-Objekt und präzisem Gamepad-Debug-Overlay.

- **Umfang & Dateien:**
  - Projekt-Setup: `package.json` (`three`, `@types/three`, `typescript`, `vite`, `vitest`), `tsconfig.json`
    (`strict: true`), `vite.config.ts`, `index.html`.
  - `src/engine/Renderer.ts`, `src/engine/GameLoop.ts`: Initialisierung des Renderers, Resize-Handling,
    Fixed-Timestep-Loop.
  - `src/input/deadzone.ts`, `src/input/GamepadReader.ts`, `src/input/KeyboardReader.ts`, `src/input/InputManager.ts`:
    Vollständiges Xbox-Controller-Mapping (Linker Stick mit konfigurierbarer `0.15`-Deadzone, `A`/`RT`
    Flügelschlag-Signal, Rechter Stick Kamera-Achsen, Y-Invert-Toggle) + vollständiger
    `WASD`/Pfeiltasten/`Space`-Fallback + Connect/Disconnect-Erkennung.
  - `src/world/TestArena.ts` & `src/entities/PlaceholderCraft.ts`: Prozedurales Schachbrett-Testfeld mit farbigen
    Referenzsäulen zur Raumwahrnehmung sowie ein gerichteter Low-Poly-Gleiter, der bereits direkt auf Stick- und
    Flap-Inputs reagiert.
  - `src/ui/InputDebugOverlay.ts`: Kompaktes Live-Overlay (2D-Fadenkreuz für linken & rechten Stick inkl.
    eingezeichneter `0.15`-Deadzone, Roh- vs. gefilterte Achsenwerte, `A`/`RT`-Trigger-Balken, aktives Eingabegerät,
    Y-Invert-Status, FPS & Draw-Calls).
  - Unit-Tests: `src/input/__tests__/deadzone.test.ts`.
- **Lokale Abnahmekriterien (Controller-Test):**
  1. `npm install && npm run dev` startet fehlerfrei; Szene läuft flüssig mit 60 FPS.
  1. Xbox Wireless Controller wird beim ersten Tastendruck erkannt; das Debug-Overlay zeigt exakte Stick-Auslenkungen,
     greifende `0.15`-Deadzone ohne Drift, `A`-Button & analogen `RT`-Ausschlag sowie den rechten Stick.
  1. Ohne Controller funktioniert alles nahtlos per `WASD`/Pfeiltasten + `Leertaste`.

______________________________________________________________________

### Meilenstein 2: Vogel & Fluggefühl

**Ziel:** Der farbenfrohe prozedurale Ara-Papagei fliegt geschmeidig mit lebendiger Flügelanimation, kinderfreundlicher
Arcade-Flugphysik und weicher 3rd-Person-Verfolgerkamera.

- **Umfang & Dateien:**
  - `src/entities/birds/BirdSpecies.ts`, `src/entities/birds/ProceduralBird.ts`: Prozedural modellierter Scharlach-Ara
    (roter Rumpf, gelb-blaue mehrgliedrige Flügelfedern, geschwungener zweifarbiger Schnabel, Augen/Wangenpartie,
    aufgefächerte Schwanzfedern) – Ersatz des Platzhalter-Gleiters.
  - `src/entities/birds/WingAnimator.ts`: Zweigelenkige Flügelanimation (Schulter + Außenflügel mit Phasenversatz):
    kräftiger Schlagzyklus gekoppelt an `A`/`RT`/`Space`, ruhiger Erhaltungsschlag im Reiseflug und gestreckte
    **Gleitflug-Pose** mit leichter V-Stellung im Sinkflug. Schwanzfedern neigen/spreizen sich beim Kurvenflug.
  - `src/flightPhysics/FlightConfig.ts`, `src/flightPhysics/FlightState.ts`, `src/flightPhysics/FlightDynamics.ts`:
    Arcade-Flugmodell (garantiert kein Strömungsabriss, geschmeidiges Rollen/Gieren, Auto-Leveling,
    Flügelschlag-Auftrieb + Speed-Boost, sanfter Abprall am Testboden).
  - `src/engine/FollowCamera.ts`: Gedämpfte 3rd-Person-Verfolgerkamera (*Smooth Follow*), geschwindigkeitsabhängiges
    leichtes FOV-Feedback sowie freie Drehung per rechtem Stick inklusive sanfter automatischer Rückkehr hinter den
    Vogel nach dem Loslassen.
  - Unit-Tests: `src/flightPhysics/__tests__/FlightDynamics.test.ts`.
- **Lokale Abnahmekriterien (Controller-Test):**
  1. Der Ara reagiert direkt, weich und nachvollziehbar auf den linken Stick (Kurvenneigung + Steigen/Sinken;
     Y-Invertierung per Knopfdruck umschaltbar).
  1. `A` / `RT` lösen sichtbar kräftige Flügelschläge samt Auftrieb und kleinem Vorwärtsschub aus; im Sinkflug geht der
     Ara sauber in die Gleitpose über.
  1. Es ist unmöglich, einen Strömungsabriss oder Absturz zu provozieren; der rechte Stick dreht die Kamera frei um den
     Vogel und schwenkt nach Loslassen butterweich zurück.

______________________________________________________________________

### Meilenstein 3: Dschungel-Welt

**Ziel:** Vollständiges spielbares Dschungel-Biom mit Hügellandschaft, Flusslauf, dichten `InstancedMesh`-Baumgruppen,
tropischer Atmosphäre, sanftem Kollisionsabprall sowie Sammelobjekten samt HUD.

- **Umfang & Dateien:**
  - `src/world/SeededNoise.ts`, `src/world/BiomeDefinition.ts`, `src/world/JungleBiome.ts`: Deterministisches
    Simplex/FBM-Noise und Biom-Konfiguration.
  - `src/world/JungleTerrain.ts`: Prozedurale Hügellandschaft (`~800m x 800m` Spielbereich mit sanfter
    Rand-Rückführung), eingeschnittenes gewundenes Flusstal, Vertex-Color-Schattierung (Sandufer, saftiges
    Dschungelgrün, sonnige Hügelkuppen) sowie schnelle Höhen-/Normalen-Abfrage.
  - `src/world/RiverWater.ts`: Türkisfarbener Flusslauf mit animierten Wellen/Sonnenreflexen.
  - `src/world/InstancedFoliage.ts`: Dichte Baumgruppen (Regenwaldbäume & Palmen), Uferfelsen und Büsche
    **ausschließlich über `THREE.InstancedMesh`** inkl. `SpatialGrid`-Kollisionsdaten.
  - `src/world/Atmosphere.ts`: Tropisches warmes Sonnenlicht, Himmelskuppel und sanfter Distanznebel (`FogExp2`).
  - `src/flightPhysics/CollisionResolver.ts`: Sanfter, frustfreier Abprall an Terrain, Flusswasser und Bäumen sowie
    Kamera-Bodenfreiheit.
  - `src/entities/CollectiblesManager.ts` & `src/ui/HudOverlay.ts`: Schwebende **goldene Durchflugringe** (entlang
    kurviger Tal- und Flussrouten) + **tropische Früchte** (nahe Baumkronen/Ufer) mit Einsammel-Animation und
    kinderfreundlichem HUD-Zähler. Debug-Overlay bleibt per `F3` / `Select` zuschaltbar.
  - Unit-Tests: `src/flightPhysics/__tests__/CollisionResolver.test.ts`, `src/world/__tests__/JungleTerrain.test.ts`.
- **Lokale Abnahmekriterien (Controller-Test):**
  1. Konstante **60 FPS** bei 1080p in Chrome trotz dichter Bewaldung (niedrige Draw-Calls im `F3`-Overlay überprüfbar).
  1. Kollisionen mit Hügeln, Fluss oder Bäumen führen zuverlässig zu einem weichen Abpraller nach oben/vorn ohne
     Hängenbleiben oder Game Over.
  1. Goldene Ringe und Früchte lassen sich flüssig einsammeln und zählen im HUD hoch.

______________________________________________________________________

### Meilenstein 4: Ausbau & Feinschliff

**Ziel:** Prozedurale Web-Audio-Klangkulisse, per Controller bedienbares Vogel-Auswahlmenü (Ara, Tukan, Kakadu) und
saubere Architektur-Vorbereitung für weitere Biome.

- **Umfang & Dateien:**
  - `src/engine/AudioSystem.ts`: Prozeduraler Web-Audio-Synthesizer (ohne externe Audiodateien): weiches
    Flügelschlag-Rauschen (gekoppelt an Schlagstärke), fröhlicher Klang beim Einsammeln von Ringen/Früchten
    (unterschiedliche Tonhöhen/Akkorde), sanftes Abprall-/Wasser-Geräusch sowie dezentes Fahrtwind- &
    Dschungel-Ambiente; Lautstärke/Mute steuerbar.
  - Erweiterung `src/entities/birds/BirdSpecies.ts` & `src/entities/birds/ProceduralBird.ts`: Zwei weitere markant
    modellierte Vögel mit leicht eigenem, aber stets kinderfreundlichem Flugcharakter:
    - **Ara (Macaw):** Ausgewogener Allrounder, leuchtend rot-gelb-blau, langer Stufenschwanz.
    - **Blauara (Hyazinthara):**: Tiefblaues Gefieder, auffällige gelbe Hautringe um die Augen und am
      Unterschnabelansatz. Dieser Blauara soll auch der neue Default sein.
    - **Tukan (Toucan):** Schwarzes Gefieder, weißer Brustlatz, großer orange-gelber Schnabel, besonders ruhiger
      Gleitflug.
    - **Kakadu (Cockatoo):** Weißes Gefieder mit gelber, sich beim Flügelschlag aufstellender Federhaube, besonders
      wendig.
  - `src/ui/BirdSelectMenu.ts`: Übersichtlich gestaltetes Start-/Pausen-Auswahlmenü mit nahtloser
    **Xbox-Controller-Navigation** (D-Pad / Linker Stick zum Wechseln, `A` zum Starten/Bestätigen, `Y` für
    Y-Achsen-Invertierung, `Start`/`Menu` bzw. `Esc` im Flug zum Öffnen) sowie Maus-/Tastatur-Bedienung.
  - `src/world/BiomeDefinition.ts` (`BiomeRegistry`): Saubere Entkopplung des Weltgenerators über ein austauschbares
    `BiomeDefinition`-Interface inkl. vorbereitetem Slot/Stub für zukünftige Biome (z. B. Küsteninseln / Canyon),
    auswählbar bzw. erweiterbar ohne Eingriff in Engine oder Flugphysik.
- **Lokale Abnahmekriterien (Controller-Test):**
  1. Kompletter Spielfluss vom Start weg **ohne Maus/Tastatur** rein mit dem Xbox Wireless Controller bedienbar (Vogel
     wählen -> losfliegen -> pausieren -> Vogel wechseln).
  1. Ara, Tukan und Kakadu unterscheiden sich optisch klar (inkl. charakteristischer Details wie Tukan-Schnabel und
     Kakadu-Haube) und fliegen sich rund.
  1. Prozedurale Sounds reagieren stimmig auf Flügelschläge, Einsammeln, Windgeschwindigkeit und sanfte Abpraller.

______________________________________________________________________

## Verifikationsplan (über alle Phasen)

### Automatisierte Prüfungen (durch den Agenten am Ende jedes Meilensteins)

```bash
# Strikte TypeScript-Typprüfung ohne Emit-Fehler
npm run typecheck

# Unit-Tests für Deadzone/Input, Flugphysik, Höhenfeld & Kollisions-Abprall
npm run test

# Produktions-Build-Prüfung mit Vite
npm run build
```

### Manuelle Verifikation (durch dich nach jedem Meilenstein)

1. Lokales Starten über `npm run dev` in **Google Chrome unter Windows (1080p)**.
1. Test mit verbundenem **Xbox Wireless Controller** anhand der jeweiligen Meilenstein-Checkliste (insb. Stick-Gefühl,
   Flügelschlag auf `A`/`RT`, Kamera-Rückführung am rechten Stick, 60-FPS-Stabilität).
1. Kurzer Gegentest per Tastatur (`WASD` + `Space`).
1. Freigabe für den jeweils nächsten Meilenstein.
