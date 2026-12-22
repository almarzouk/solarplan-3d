# Calculation method

Everything runs in `engine/`, in 15-minute steps, for ten weather years (2014 to 2023).

1. **Geometry.** Local frame in metres, x east, y north, z up. Each roof face has its own frame u (along the eave), v (up the slope), n.
   A module is a centre point in that frame plus rotation, orientation and tilt. The backend rebuilds the building from the inputs and
   validates every module with polygons; the browser's own check only gives instant feedback while dragging.
   Official LoD2 models are turned from grid north to true north and corrected for the scale of the map grid. Roof pieces that form one plane
   (under 3° and 12 cm apart) are joined, because surveys cut warped roofs into triangles. Edges shared with a neighbouring house become party walls.
2. **Weather.** PVGIS horizontal beam and diffuse irradiance per hour, interpolated to quarter-hours through the clearness index, so the
   energy of each hour is kept.
3. **Shading.** For four points per module the horizon formed by roof, chimneys, trees, blocks and neighbouring buildings is computed in 1°
   steps. It reduces the direct part by sun position and the diffuse part by the visible sky. A partly shaded module loses twice its shaded
   share, a simple stand-in for bypass diodes. Far terrain is not included.
4. **Irradiance and power.** Perez transposition, Martin-Ruiz reflection, Faiman module temperature, Huld efficiency model with the PVGIS
   coefficients and a constant spectral gain of 1.0167 (the mean PVGIS reports for the ten sites). Itemised losses for soiling, mismatch,
   wiring, light-induced degradation, snow and downtime, then an inverter with a part-load curve and clipping.
5. **Demand.** Four measured households scaled to the entered consumption; opening hours or an uploaded quarter-hour meter file for businesses; a heat pump that follows the outdoor
   temperature of the same weather year; an electric car charged from the sun first or right after arrival.
6. **Dispatch.** Sun to load, then battery, then grid. The legal export limit applies per quarter-hour. The battery never charges from the grid.
   All scenarios (weather years × households, new and aged) run at once as arrays.
7. **Finances.** Twenty years of savings, feed-in payment, maintenance and one inverter replacement, with ageing modules and battery. No loan, no
   discounting. When a tariff is not in force yet, the result also shows the case without any payment.

The range in a result is the lowest and highest scenario, not a statistical confidence interval.

The typical days in a result are averages per quarter-hour of German clock time, daylight saving included.

## What the gates measured

Largest deviation from PVGIS over ten sites and three years: 2.2 % with the PVGIS loss figure, 2.3 % with the itemised losses, both for an
east-facing roof at 45° in Rostock. Most sites are within 1 %. PVGIS is a model itself; a built system can deviate more.
