# Nautical Navigation Tools

Nautical Navigation Tools is a browser-based map for plotting and managing
nautical fixes, routes, bearings, and celestial sights.

**[Open the live demo](https://barry-ballantines.github.io/navi-tools)**

## Using the map

The full-screen map includes OpenStreetMap tiles, an OpenSeaMap seamark overlay,
a coordinate grid, and a layer switcher. Use the toolbar to create navigation
objects, and select objects on the map to inspect or edit them in the information
panel. The compass rose can be moved and resized; it shows magnetic variation
for the location beneath its center.

Open the upper-right **Layers** menu and choose **Visibility** to show or hide
all celestial fixes together or choose them individually. Each fix's intercept
sights follow its visibility. Choices are saved in the browser's local storage.
Hiding a celestial fix also clears the selection of that fix and its connected
navigation objects.

### Navigation tools

- **FIX** — Select FIX, then click the map to place a named fix. Fixes can be
  moved by dragging or edited in the information panel, including choosing a
  circle, square, or triangle symbol. The circle is the default.
- **DR** — Select a FIX or DR, then choose DR and enter a true bearing and
  distance in nautical miles. The resulting dead-reckoning point can start
  another DR leg.
- **GCR** — Select a FIX, choose GCR, then click the map to place the destination
  FIX. The app draws a great-circle route between the two fixes and updates it
  when either endpoint moves.
- **BRG TO** — Select a FIX and choose BRG TO to create a bearing line to it.
  Its endpoint can be dragged to change the line length while keeping the
  entered bearing.
- **INT** — Select a FIX and choose INT to plot a celestial intercept. Enter the
  star name, zenith bearing, and signed intercept distance: positive is
  **TOWARDS**, negative is **AWAY**. The map shows the sight and its line of
  position (LOP).
- **Calc EP** — Select a DR and choose Calc EP to calculate a FIX using selected
  celestial LOPs. The robust Huber least-squares fit uses the DR as its local
  origin; adjust the Huber cutoff (default 1 nm) to control outlier resistance.
  With one LOP, the EP is the closest point on that line to the DR. Multiple
  LOPs must not all be parallel or too close to parallel.

Select points or lines to view their details. FIX positions and labels, line
bearing and distance, and INT sight data can be edited in the information panel.
Use **Delete** to remove a selected object; dependent objects are confirmed
before a cascade deletion. **Clear** removes the navigation data from the map.

### Saving and sharing

Navigation data and the map's last center and zoom are saved in your browser's
local storage. This data is specific to the browser and site origin. Use
**IN/OUT** to view, download, or upload navigation JSON, and activate uploaded
data in the app. Calc EP remembers the selected LOPs and Huber cutoff for each
DR; these settings are included in navigation storage and IN/OUT JSON. Clearing
the map removes its saved navigation graph.

The map uses online map tiles and loads Leaflet and magnetic-variation assets
from external services, so an internet connection is needed for those features.

## Running locally

Python 3 is used only to serve the static files; no Python packages are needed.
From the project directory, run:

```powershell
python navitools.py
```

The server opens the site at <http://localhost:8000>. Run the command from the
project directory so it can find `index.html`.

## Tests

The JavaScript regression tests use Node.js 18 or later:

```powershell
node --test app.test.js
```
