# Projekt-Spezifikation: Parrot Flight (3D-Vogelflug-Spiel)

## 1. Tech-Stack & Systemanforderungen

- **Basis:** Vite, TypeScript, Three.js
- **Assets:** Keine externen 3D-Modelle oder Texturen für den Prototyp – alle Modelle, Animationen und Texturen werden
  prozedural im Code erzeugt, damit das Projekt sofort lauffähig ist.
- **Performance:** Stabile 60 FPS in Google Chrome unter Windows (1080p). Wiederkehrende Objekte (Bäume, Blätter, Deko)
  zwingend über `InstancedMesh` rendern, um Draw-Calls niedrig zu halten.
- **Architektur & Code-Qualität:**
  - Strikte Trennung in Module: `src/engine/`, `src/flightPhysics/`, `src/input/`, `src/world/`, `src/entities/`,
    `src/ui/`.
  - Alle Code-Kommentare auf Englisch.

## 2. Steuerung (Kernanforderung)

- **Primär (Xbox Wireless Controller via HTML5 Gamepad API, Standard-Mapping):**
  - **Linker Stick:** Lenken (Gieren/Rollen) und Steigen/Sinken (konfigurierbare Deadzone: `0.15`).
  - **A-Taste / RT:** Flügelschlag (Auftrieb + kleiner Geschwindigkeits-Boost).
  - **Rechter Stick:** Freie Kameradrehung um den Vogel (kehrt nach Loslassen sanft hinter den Vogel zurück).
- **Sekundär (Tastatur-Fallback):**
  - Vollständige Steuerung per `WASD` / Pfeiltasten + `Leertaste` (Flügelschlag), damit Tests auch ohne angeschlossenen
    Controller möglich sind.

## 3. Gameplay & Flugphysik

- **Arcade-Flugphysik:** Kinderfreundlich, kein Strömungsabriss, kein harter Absturz / Game Over. Bei Kollision mit
  Boden, Wasser oder Bäumen prallt der Vogel sanft ab und fliegt weiter.
- **Kamera:** 3rd-Person-Verfolgerkamera mit weicher Dämpfung (Smooth Follow).
- **Spielfigur:** Prozedural gebauter, farbenfroher Ara-Papagei mit animierten Flügeln (Flügelschlag gekoppelt an Input,
  Gleitflug-Pose im Sinkflug).

## 4. Umgebung (Phase 1)

- **Biom:** Prozeduraler Dschungel mit Hügellandschaft, Fluss, dichten Baumgruppen, tropischer Lichtstimmung und
  leichtem Distanznebel.
- **Spielziel:** Schwebende goldene Ringe oder Früchte zum Einsammeln mit einfachem Zähler im HUD.

## 5. Arbeitsweise & Meilensteine

Erstelle zunächst **nur** einen Architektur- und Phasenplan (4 testbare Meilensteine) und schreibe noch keinen Code:

1. **Grundgerüst & Input:** Vite/Three.js-Setup, Testfläche, Platzhalter-Objekt, Gamepad-API mit kleinem Debug-Overlay
   für Stick-Werte.
1. **Vogel & Fluggefühl:** Prozeduraler Papagei mit Flügelanimation, Arcade-Flugphysik, Verfolgerkamera.
1. **Dschungel-Welt:** Terrain, Wasser, instanzierte Bäume, Licht/Nebel, Kollisionsabprall, Sammelobjekte & HUD.
1. **Ausbau & Feinschliff:** Web-Audio-Sounds, Vogel-Auswahlmenü (Ara, Tukan, Kakadu) mit Controller-Navigation,
   Vorbereitung für weitere Biome.

**Wichtig:** Implementiere nach Planfreigabe immer nur **einen Meilenstein pro Durchlauf** und stoppe danach, damit ich
das Ergebnis lokal mit dem Controller testen kann.
