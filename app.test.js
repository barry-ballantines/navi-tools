const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function distanceInNM(first, second) {
    const radians = degrees => degrees * Math.PI / 180;
    const latitudeDifference = radians(second.lat - first.lat);
    const longitudeDifference = radians(second.lng - first.lng);
    const latitude1 = radians(first.lat);
    const latitude2 = radians(second.lat);
    const haversine =
        Math.sin(latitudeDifference / 2) ** 2 +
        Math.cos(latitude1) * Math.cos(latitude2) *
        Math.sin(longitudeDifference / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(haversine)) / 1852;
}

function destinationPosition(start, bearingDegrees, distanceNM) {
    const angularDistance = distanceNM * 1852 / 6371000;
    const bearing = bearingDegrees * Math.PI / 180;
    const latitude1 = start.lat * Math.PI / 180;
    const longitude1 = start.lng * Math.PI / 180;
    const latitude2 = Math.asin(
        Math.sin(latitude1) * Math.cos(angularDistance) +
        Math.cos(latitude1) * Math.sin(angularDistance) * Math.cos(bearing)
    );
    const longitude2 = longitude1 + Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latitude1),
        Math.cos(angularDistance) - Math.sin(latitude1) * Math.sin(latitude2)
    );
    return {
        lat: latitude2 * 180 / Math.PI,
        lng: (longitude2 * 180 / Math.PI + 540) % 360 - 180
    };
}

function createApp(options = {}) {
    const eventHandlers = {};
    let nextElementId = 1;
    const element = (id, tagName) => ({
        id,
        innerHTML: "",
        textContent: "",
        value: "",
        style: {},
        hidden: false,
        disabled: false,
        tagName: tagName || (id.toLowerCase().includes("bearing") ||
            id.toLowerCase().includes("distance") ||
            id.toLowerCase().includes("label") ||
            id.toLowerCase().includes("position")
            ? "INPUT"
            : "DIV"),
        children: [],
        classList: { add() {}, remove() {} },
        attributes: {},
        files: [],
        setAttribute(name, value) { this.attributes[name] = value; },
        getAttribute(name) { return this.attributes[name] || null; },
        querySelector() { return element(id + "Child"); },
        appendChild(child) {
            this.children.push(child);
            child.parentNode = this;
            return child;
        },
        replaceChildren(...children) {
            this.children = [];
            children.forEach(child => this.appendChild(child));
        },
        addEventListener(event, handler) {
            this.listeners = this.listeners || {};
            this.listeners[event] = handler;
            eventHandlers[this.id + ":" + event] = handler;
        },
        click() {
            this.clickCount = (this.clickCount || 0) + 1;
            if (this.onclick) {
                this.onclick();
            }
            if (this.listeners && this.listeners.click) {
                this.listeners.click({
                    preventDefault() {},
                    stopPropagation() {}
                });
            }
        },
        showModal() { this.open = true; },
        close() { this.open = false; },
        focus() {}
    });
    const elements = Object.fromEntries(
        [
            "info", "infoClose", "infoMessage", "menuToggle", "toolbarActions",
            "fixTool", "drTool", "gcrTool", "brgToTool", "intTool", "epTool",
            "clearTool",
            "epDialog", "epForm", "epClose", "epCancel", "epLopItems",
            "epHuberCutoff", "epMessage", "epCalculate",
            "ioTool", "ioDialog", "ioClose", "ioText", "ioMessage", "ioFile",
            "ioUpload", "ioDownload", "ioActivate",
            "visibilityDialog", "visibilityClose", "visibilityPointPositions",
            "visibilityAll",
            "visibilityItems", "visibilityMessage",
            "pointInfo", "pointType", "pointLabel", "pointPosition",
            "pointSymbolField", "pointSymbol",
            "deleteObject", "deleteLineObject", "deleteInterceptObject",
            "deleteRouteObject", "lineInfo", "lineTitle", "lineBearing", "lineDistance",
            "drPopup", "drForm",
            "interceptInfo", "interceptName", "interceptBearing", "interceptDistance",
            "drStartLabel", "drBearing", "drDistance", "drError", "drCancel",
            "brgToPopup", "brgToForm", "brgToFixLabel", "brgToBearing",
            "brgToError", "brgToCancel",
            "intPopup", "intForm", "intFixLabel", "intName", "intBearing",
            "intDistance", "intError", "intCancel",
            "magCompassRose", "magCompassTextTop", "magCompassTextBottom"
        ]
            .map(id => [id, element(id)])
    );
    elements.pointInfo.hidden = true;
    elements.deleteObject.hidden = true;
    elements.deleteLineObject.hidden = true;
    elements.deleteInterceptObject.hidden = true;
    elements.deleteRouteObject.hidden = true;
    elements.menuToggle.attributes["aria-expanded"] = "true";
    elements.toolbarActions.hidden = false;
    elements.lineInfo.hidden = true;
    elements.drPopup.hidden = true;
    elements.brgToPopup.hidden = true;
    elements.interceptInfo.hidden = true;
    elements.intPopup.hidden = true;
    elements.drTool.disabled = true;
    elements.gcrTool.disabled = true;
    elements.brgToTool.disabled = true;
    elements.intTool.disabled = true;
    elements.epTool.disabled = true;
    const layers = new Set();
    const markers = [];
    const lines = [];
    const handlers = {};
    const layerControl = {};
    const gridDrawOperations = [];
    const gridLabels = [];
    const gridLabelPositions = [];
    const gridBackgrounds = [];
    const gridState = {
        pixelBounds: {
            min: { x: 0, y: 0 },
            max: { x: 256, y: 256 }
        },
        font: "",
        fillStyle: "",
        textAlign: "",
        textBaseline: "",
        redraws: 0
    };
    const magneticLocations = [];
    const currentYear = new Date().getFullYear();
    const compassHandlers = {};
    const compassStyle = {};
    const compassClasses = new Set();
    const confirmations = [];
    const downloads = [];
    const blobUrls = new Map();
    let nextBlobUrl = 1;
    const storageValues = options.storageValues || new Map();
    const storage = options.storage || {
        getItem(key) {
            if (options.failStorageRead) {
                throw new Error("storage read denied");
            }
            return storageValues.has(key) ? storageValues.get(key) : null;
        },
        setItem(key, value) {
            if (options.failStorageWrite) {
                throw new Error("storage write denied");
            }
            storageValues.set(key, value);
        },
        removeItem(key) {
            if (options.failStorageWrite) {
                throw new Error("storage write denied");
            }
            storageValues.delete(key);
        }
    };
    class MockBlob {
        constructor(parts, options) {
            this.text = parts.join("");
            this.type = options.type;
        }
    }
    let confirmResult = true;
    const compass = {
        style: compassStyle,
        get offsetWidth() {
            return parseFloat(compassStyle.width) || 240;
        },
        get offsetHeight() {
            return parseFloat(compassStyle.height) || 240;
        },
        classList: {
            add(className) { compassClasses.add(className); },
            remove(className) { compassClasses.delete(className); }
        },
        addEventListener(event, handler) {
            compassHandlers[event] = handler;
        },
        setPointerCapture() {},
        getBoundingClientRect() {
            return {
                left: parseFloat(compassStyle.left) || 100,
                top: parseFloat(compassStyle.top) || 100,
                width: parseFloat(compassStyle.width) || 240,
                height: parseFloat(compassStyle.height) || 240
            };
        }
    };
    let mapDraggingDisabled = false;
    let mapCenter = { lat: 54, lng: 10 };
    let mapZoom = 6;
    const map = {
        setView(center, zoom) {
            mapCenter = Array.isArray(center)
                ? { lat: center[0], lng: center[1] }
                : center;
            mapZoom = zoom;
            return this;
        },
        on(event, handler) {
            handlers[event] = handlers[event] || [];
            handlers[event].push(handler);
        },
        removeLayer(layer) { layers.delete(layer); },
        addLayer(layer) { layers.add(layer); return this; },
        getCenter() { return mapCenter; },
        getZoom() { return mapZoom; },
        getPixelBounds() { return gridState.pixelBounds; },
        getContainer() {
            return {
                getBoundingClientRect: () => ({
                    left: 0, top: 0, width: 1000, height: 800
                })
            };
        },
        containerPointToLatLng(point) {
            return {
                lat: 54 + (point.y - 220) / 100,
                lng: 10 + (point.x - 220) / 100
            };
        },
        dragging: {
            disable() { mapDraggingDisabled = true; },
            enable() { mapDraggingDisabled = false; }
        },
        unproject(point) { return { lat: 85 - point.y / 256, lng: point.x / 256 }; },
        project(latlng) { return { x: latlng.lng * 256, y: (85 - latlng.lat) * 256 }; },
        latLngToLayerPoint(latlng) {
            const scale = 256 * 2 ** (mapZoom - 6);
            return {
                x: latlng.lng * scale,
                y: (85 - latlng.lat) * scale
            };
        },
        layerPointToLatLng(point) {
            const scale = 256 * 2 ** (mapZoom - 6);
            return {
                lat: 85 - point.y / scale,
                lng: point.x / scale
            };
        }
    };
    class MockLayer {
        constructor() {
            this.events = {};
        }

        on(event, handler) {
            this.events[event] = handler;
            return this;
        }

        fire(event) {
            if (this.events[event]) {
                this.events[event]();
            }
        }

        addTo() {
            layers.add(this);
            return this;
        }

    }
    class MockMarker extends MockLayer {
        constructor(latlng, options) {
            super();
            this.latlng = latlng;
            this.options = options;
            this.icon = options.icon;
            this.getLatLng = () => this.latlng;
            this.dragTo = position => {
                this.latlng = position;
                this.fire("drag");
            };
            this.endDrag = () => this.fire("dragend");
            this.iconHistory = [options.icon];
            markers.push(this);
        }

        setIcon(icon) {
            this.icon = icon;
            this.options.icon = icon;
            this.iconHistory.push(icon);
        }

        setLatLng(latlng) {
            this.latlng = latlng;
            return this;
        }
    }
    class MockPolyline extends MockLayer {
        constructor(latlngs, options) {
            super();
            this.latlngs = latlngs;
            this.options = options;
            const classes = new Set((options.className || "").split(/\s+/).filter(Boolean));
            this.element = {
                classList: {
                    toggle(className, enabled) {
                        if (enabled) {
                            classes.add(className);
                        } else {
                            classes.delete(className);
                        }
                    },
                    contains: className => classes.has(className)
                }
            };
            this.getElement = () => this.element;
            this.setLatLngs = positions => {
                this.latlngs = positions;
            };
            lines.push(this);
        }
    }
    class MockGridLayer extends MockLayer {
        constructor(options) {
            super();
            this.options = options;
        }

        getTileSize() {
            return { x: 256, y: 256 };
        }

        redraw() {
            gridState.redraws += 1;
            return this;
        }
    }
    const L = {
        Marker: MockMarker,
        GridLayer: {
            extend(definition) {
                return class extends MockGridLayer {
                    createTile(coords) {
                        return definition.createTile.call(this, coords);
                    }
                };
            }
        },
        map: () => map,
        tileLayer: () => ({
            addTo() {
                layers.add(this);
                return this;
            }
        }),
        control: {
            layers(baseLayers, overlays, options) {
                const layersList = element("layersList", "FORM");
                const container = element("layersControl", "DIV");
                container.querySelector = selector =>
                    selector === ".leaflet-control-layers-list"
                        ? layersList
                        : null;
                layerControl.baseLayers = baseLayers;
                layerControl.overlays = overlays;
                layerControl.options = options;
                layerControl.list = layersList;
                return {
                    onAdd() { return container; },
                    addTo() {
                        layerControl.container = this.onAdd();
                        layerControl.visibilityButton = layersList.children[0];
                        return this;
                    }
                }
            }
        },
        point: (x, y) => ({ x, y }),
        latLng: (lat, lng) => ({ lat, lng }),
        divIcon: options => options,
        marker: (latlng, options) => new MockMarker(latlng, options),
        polyline: (latlngs, options) => new MockPolyline(latlngs, options)
    };
    const sandboxContext = {
        L,
        document: {
            getElementById: id => id === "compassRose" ? compass : elements[id],
            querySelector: selector => selector === ".compass-rose" ? compass : null,
            querySelectorAll: () => Object.values(elements),
            addEventListener: (event, handler) => {
                eventHandlers["document:" + event] = handler;
            },
            createElement: tagName => {
                if (tagName === "a") {
                    return {
                        parentNode: null,
                        click() {
                            downloads.push({
                                name: this.download,
                                text: blobUrls.get(this.href).text
                            });
                        },
                        remove() {
                            this.parentNode = null;
                        }
                    };
                }
                const created = element("created-" + nextElementId++, tagName);
                created.getContext = () => ({
                        set font(value) { gridState.font = value; },
                        set fillStyle(value) { gridState.fillStyle = value; },
                        set textAlign(value) { gridState.textAlign = value; },
                        set textBaseline(value) { gridState.textBaseline = value; },
                        beginPath() { gridDrawOperations.push("begin"); },
                        moveTo() { gridDrawOperations.push("move"); },
                        lineTo() { gridDrawOperations.push("line"); },
                        stroke() { gridDrawOperations.push("stroke"); },
                        measureText(text) { return { width: text.length * 5 }; },
                        fillRect(x, y, width, height) {
                            gridBackgrounds.push({
                                x, y, width, height, fillStyle: gridState.fillStyle
                            });
                        },
                        fillText(text, x, y) {
                            gridDrawOperations.push("label");
                            gridLabels.push(text);
                            gridLabelPositions.push({
                                text,
                                x,
                                y,
                                textAlign: gridState.textAlign,
                                textBaseline: gridState.textBaseline,
                                fillStyle: gridState.fillStyle
                            });
                        }
                    });
                return created;
            },
            body: {
                appendChild(child) { child.parentNode = this; }
            }
        },
        fetch: () => Promise.resolve({
            ok: true,
            text: () => Promise.resolve("WMM2025")
        }),
        cof2Obj: text => text,
        geoMagFactory: () => (lat, lng, altitude, date) => {
            magneticLocations.push({ lat, lng });
            return { dec: 5 + (date.getFullYear() - currentYear) * 0.1 };
        },
        console: { error() {} }
        ,
        window: {
            confirm(message) {
                confirmations.push(message);
                return confirmResult;
            },
            localStorage: storage,
            Blob: MockBlob,
            URL: {
                createObjectURL(blob) {
                    const url = "blob:mock-" + nextBlobUrl++;
                    blobUrls.set(url, blob);
                    return url;
                },
                revokeObjectURL(url) {
                    blobUrls.delete(url);
                }
            }
        }
    };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, "app.js"), "utf8"),
        sandboxContext
    );
    return {
        elements,
        downloads,
        storage,
        storageValues,
        get markers() {
            return markers.filter(marker =>
                Object.hasOwn(marker.options, "draggable") &&
                Object.hasOwn(marker.options, "alt")
            );
        },
        get activeMarkers() {
            return this.markers.filter(marker => layers.has(marker));
        },
        get bearingHandles() {
            return markers.filter(marker =>
                marker.options.icon.className === "navigation-bearing-handle"
            );
        },
        get interceptHandles() {
            return markers.filter(marker =>
                ["intercept-arrow-handle", "intercept-lop-handle"]
                    .includes(marker.options.icon.className)
            );
        },
        get interceptStars() {
            return markers.filter(marker =>
                marker.options.icon.className === "intercept-star-icon"
            );
        },
        get annotations() {
            return markers.filter(marker => marker.options.interactive === false);
        },
        lines, layers, layerControl, gridDrawOperations,
        gridLabels, gridLabelPositions, gridBackgrounds,
        gridFont: () => gridState.font,
        gridRedraws: () => gridState.redraws,
        compass, compassStyle, magneticLocations,
        compassClasses,
        mapDraggingDisabled: () => mapDraggingDisabled,
        ready: () => vm.runInNewContext("magneticVariationUpdate", sandboxContext),
        grid: () => vm.runInNewContext("coordinateGrid", sandboxContext),
        elements,
        visibilityCheckboxes: () =>
            vm.runInNewContext("visibilityCheckboxes", sandboxContext),
        openVisibilityDialog: () => layerControl.visibilityButton.click(),
        changeVisibility: (type, id, visible) => {
            const checkbox = vm.runInNewContext(
                "visibilityCheckboxes.get(" + JSON.stringify(type + ":" + id) + ")",
                sandboxContext
            );
            checkbox.checked = visible;
            checkbox.listeners.change();
        },
        changeAllVisibility: visible => {
            elements.visibilityAll.checked = visible;
            eventHandlers["visibilityAll:change"]();
        },
        confirmations,
        setConfirmResult: result => {
            confirmResult = result;
        },
        fireMapEvent: event => handlers[event].forEach(handler => handler()),
        setGridPixelBounds: pixelBounds => {
            gridState.pixelBounds = pixelBounds;
        },
        setViewport: (lat, lng, zoom) => {
            map.setView([lat, lng], zoom);
            handlers.moveend.forEach(handler => handler());
            handlers.zoomend.forEach(handler => handler());
        },
        viewport: () => ({ center: mapCenter, zoom: mapZoom }),
        formatGridCoordinate: (value, isLatitude, precision) =>
            vm.runInNewContext(
                `formatGridCoordinate(${value}, ${isLatitude}, ${precision})`,
                sandboxContext
            ),
        click: (lat, lng) =>
            handlers.click.forEach(handler =>
                handler({ latlng: { lat, lng } })
            ),
        endDrag: index =>
            markers.filter(marker =>
                Object.hasOwn(marker.options, "draggable")
            )[index].endDrag(),
        select: id => elements[id].onclick(),
        editIoText: text => {
            elements.ioText.value = text;
            eventHandlers["ioText:input"]();
        },
        uploadFile: async text => {
            elements.ioFile.files = [{ text: async () => text }];
            await eventHandlers["ioFile:change"]({ target: elements.ioFile });
        },
        submit: id => eventHandlers[id + ":submit"]({
            preventDefault() {}
        }),
        text: () => elements.infoMessage.textContent,
        deleteKey: (key = "Delete", target = { tagName: "BODY" }) =>
            eventHandlers["document:keydown"]({
                key,
                target,
                preventDefault() {},
                defaultPrevented: false
            }),
        dragCompass: async () => {
            compassHandlers.pointerdown({
                button: 0,
                pointerType: "mouse",
                pointerId: 1,
                clientX: 120,
                clientY: 120,
                target: { closest: () => null },
                preventDefault() {}
            });
            compassHandlers.pointermove({
                pointerId: 1,
                clientX: 220,
                clientY: 320
            });
            compassHandlers.pointerup({ pointerId: 1 });
            await vm.runInNewContext("magneticVariationUpdate", sandboxContext);
        },
        resizeCompass: async () => {
            compassHandlers.pointerdown({
                button: 0,
                pointerType: "mouse",
                pointerId: 2,
                clientX: 340,
                clientY: 340,
                target: {
                    closest: selector =>
                        selector === ".compass-resize" ? {} : null
                },
                preventDefault() {}
            });
            compassHandlers.pointermove({
                pointerId: 2,
                clientX: 440,
                clientY: 440
            });
            compassHandlers.pointerup({ pointerId: 2 });
            await vm.runInNewContext("magneticVariationUpdate", sandboxContext);
        }
    };
}

test("toolbar menu collapses and info panel can close and reopen", () => {
    const app = createApp();
    const { elements } = app;

    elements.menuToggle.onclick();
    assert.equal(elements.toolbarActions.hidden, true);
    assert.equal(elements.menuToggle.getAttribute("aria-expanded"), "false");

    elements.menuToggle.onclick();
    assert.equal(elements.toolbarActions.hidden, false);
    assert.equal(elements.menuToggle.getAttribute("aria-expanded"), "true");

    elements.infoClose.onclick();
    assert.equal(elements.info.hidden, true);
    elements.fixTool.onclick();
    assert.equal(elements.info.hidden, false);
});

test("celestial visibility hides a fix and its intercepts, then restores preferences", () => {
    const app = createApp();
    const addCelestialSight = (lat, lng, name) => {
        app.select("fixTool");
        app.click(lat, lng);
        app.select("intTool");
        app.elements.intName.value = name;
        app.elements.intBearing.value = "45";
        app.elements.intDistance.value = "5";
        app.submit("intForm");
    };
    addCelestialSight(1, 2, "Sirius");
    addCelestialSight(3, 4, "Vega");

    app.openVisibilityDialog();
    assert.equal(app.elements.visibilityDialog.open, true);
    assert.equal(app.visibilityCheckboxes().size, 2);
    app.changeVisibility("fix", "point-1", false);

    assert.equal(app.layers.has(app.markers[0]), false);
    assert.equal(app.layers.has(app.lines[0]), false);
    assert.equal(app.layers.has(app.lines[1]), false);
    assert.equal(app.layers.has(app.interceptStars[0]), false);
    assert.equal(app.layers.has(app.lines[2]), true);
    assert.equal(app.layers.has(app.interceptStars[1]), true);
    assert.deepEqual(
        JSON.parse(app.storageValues.get("navi-tools.visibility.v1")),
        {
            version: 1,
            hiddenCelestialFixIds: ["point-1"],
            showPointPositions: true
        }
    );

    const restored = createApp({ storageValues: app.storageValues });
    assert.equal(restored.layers.has(restored.markers[0]), false);
    assert.equal(restored.layers.has(restored.lines[0]), false);
    assert.equal(restored.layers.has(restored.interceptStars[0]), false);
    assert.equal(restored.layers.has(restored.lines[2]), true);
    assert.equal(restored.activeMarkers.length, 1);

    restored.changeAllVisibility(false);
    assert.equal(restored.activeMarkers.length, 0);
    assert.equal(restored.lines.every(line => !restored.layers.has(line)), true);
    restored.changeAllVisibility(true);
    assert.equal(restored.activeMarkers.length, 2);
    assert.equal(restored.lines.every(line => restored.layers.has(line)), true);
});

test("point position visibility is first and persists across reloads", () => {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    assert.ok(
        html.indexOf('id="visibilityPointPositions"') <
        html.indexOf('id="visibilityAll"')
    );

    const app = createApp();
    app.select("fixTool");
    app.click(12.5, -34.25);
    assert.match(app.markers[0].icon.html, /navigation-point-position/);

    app.elements.visibilityPointPositions.checked = false;
    app.elements.visibilityPointPositions.listeners.change();
    assert.doesNotMatch(app.markers[0].icon.html, /navigation-point-position/);
    assert.match(app.markers[0].icon.html, /FIX 1/);
    assert.equal(
        JSON.parse(app.storageValues.get("navi-tools.visibility.v1"))
            .showPointPositions,
        false
    );

    const restored = createApp({ storageValues: app.storageValues });
    assert.equal(restored.elements.visibilityPointPositions.checked, false);
    assert.doesNotMatch(restored.markers[0].icon.html, /navigation-point-position/);
});

test("hiding a celestial fix hides its sight and clears selection in its DR graph", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "10";
    app.submit("drForm");
    app.select("drTool");
    app.elements.drBearing.value = "180";
    app.elements.drDistance.value = "10";
    app.submit("drForm");
    app.markers[1].fire("click");
    app.select("intTool");
    app.elements.intName.value = "Polaris";
    app.elements.intBearing.value = "0";
    app.elements.intDistance.value = "5";
    app.submit("intForm");

    app.markers[2].fire("click");
    assert.match(app.markers[2].icon.className, /navigation-point-selected/);
    app.changeVisibility("fix", "point-2", false);

    assert.equal(app.layers.has(app.markers[1]), false);
    assert.equal(app.layers.has(app.interceptStars[0]), false);
    assert.equal(app.layers.has(app.lines[2]), false);
    assert.equal(app.layers.has(app.lines[3]), false);
    assert.equal(app.layers.has(app.lines[1]), true);
    assert.equal(app.layers.has(app.markers[2]), true);
    assert.doesNotMatch(app.markers[2].icon.className, /navigation-point-selected/);
    assert.equal(
        app.lines[0].element.classList.contains("navigation-line-selected"),
        false
    );
    assert.match(app.text(), /Selection cleared/);

    app.changeVisibility("fix", "point-2", true);
    app.lines[0].fire("click");
    assert.equal(app.lines[0].element.classList.contains("navigation-line-selected"), true);
    app.changeVisibility("fix", "point-2", false);
    assert.equal(app.lines[0].element.classList.contains("navigation-line-selected"), false);
});

test("selected object info provides a touch-friendly delete action", () => {
    const app = createApp();
    const { elements } = app;

    assert.equal(elements.deleteObject.hidden, true);
    assert.equal(elements.deleteLineObject.hidden, true);
    assert.equal(elements.deleteInterceptObject.hidden, true);
    assert.equal(elements.deleteRouteObject.hidden, true);
    app.select("fixTool");
    app.click(0, 0);

    assert.equal(elements.deleteObject.hidden, false);
    elements.deleteObject.onclick();

    assert.equal(app.confirmations.length, 1);
    assert.match(app.confirmations[0], /Delete the selected point/);
    assert.equal(app.activeMarkers.length, 0);
    assert.equal(elements.deleteObject.hidden, true);
});

test("IN/OUT dialog tracks edits, uploads, and downloads the text area contents", async () => {
    const app = createApp();
    app.select("ioTool");
    const { elements } = app;
    const initialText = elements.ioText.value;

    assert.equal(elements.ioDialog.open, true);
    assert.equal(elements.ioActivate.disabled, true);
    assert.equal(JSON.parse(initialText).version, 1);

    app.editIoText(initialText + " ");
    assert.equal(elements.ioActivate.disabled, false);
    app.editIoText(initialText);
    assert.equal(elements.ioActivate.disabled, true);

    await app.uploadFile(initialText);
    assert.equal(elements.ioText.value, initialText);
    assert.equal(elements.ioActivate.disabled, false);
    assert.equal(elements.ioFile.value, "");

    app.editIoText("manually edited JSON");
    elements.ioDownload.onclick();
    assert.deepEqual(app.downloads, [{
        name: "navitools.json",
        text: "manually edited JSON"
    }]);
});

test("IN/OUT upload does not activate data, and Activate replaces after validation", async () => {
    const app = createApp();
    app.select("fixTool");
    app.click(1, 2);
    const previousStorage = app.storageValues.get("navi-tools.navigation.v1");
    const imported = createApp();
    imported.select("fixTool");
    imported.click(10, 20);
    const importedText = imported.storageValues.get("navi-tools.navigation.v1");

    app.select("ioTool");
    await app.uploadFile(importedText);
    assert.equal(app.activeMarkers.length, 1);
    assert.equal(app.activeMarkers[0].getLatLng().lat, 1);
    assert.equal(
        app.storageValues.get("navi-tools.navigation.v1"),
        previousStorage
    );

    app.elements.ioActivate.onclick();
    assert.equal(app.elements.ioDialog.open, false);
    assert.equal(app.activeMarkers.length, 1);
    assert.equal(app.activeMarkers[0].getLatLng().lat, 10);
    assert.equal(
        app.storageValues.get("navi-tools.navigation.v1"),
        importedText
    );
    assert.match(app.text(), /Navigation data activated/);
});

test("IN/OUT rejects invalid JSON and graph data without changing navigation", async () => {
    const app = createApp();
    app.select("fixTool");
    app.click(1, 2);
    const previousStorage = app.storageValues.get("navi-tools.navigation.v1");

    app.select("ioTool");
    for (const invalidText of [
        "{not valid JSON",
        JSON.stringify({ version: 99 })
    ]) {
        await app.uploadFile(invalidText);
        app.elements.ioActivate.onclick();

        assert.equal(app.elements.ioDialog.open, true);
        assert.equal(app.activeMarkers.length, 1);
        assert.equal(app.activeMarkers[0].getLatLng().lat, 1);
        assert.equal(
            app.storageValues.get("navi-tools.navigation.v1"),
            previousStorage
        );
        assert.match(app.elements.ioMessage.textContent, /JSON|invalid/i);
    }
});

test("IN/OUT keeps the active graph when storage rejects activation", async () => {
    const storageValues = new Map();
    let denyWrites = false;
    const storage = {
        getItem(key) { return storageValues.get(key) || null; },
        setItem(key, value) {
            if (denyWrites) {
                throw new Error("storage write denied");
            }
            storageValues.set(key, value);
        },
        removeItem(key) {
            if (denyWrites) {
                throw new Error("storage write denied");
            }
            storageValues.delete(key);
        }
    };
    const app = createApp({ storage, storageValues });
    app.select("fixTool");
    app.click(1, 2);
    const previousStorage = storageValues.get("navi-tools.navigation.v1");
    const imported = createApp();
    imported.select("fixTool");
    imported.click(10, 20);
    denyWrites = true;

    app.select("ioTool");
    await app.uploadFile(
        imported.storageValues.get("navi-tools.navigation.v1")
    );
    app.elements.ioActivate.onclick();

    assert.equal(app.elements.ioDialog.open, true);
    assert.equal(app.activeMarkers.length, 1);
    assert.equal(app.activeMarkers[0].getLatLng().lat, 1);
    assert.equal(
        storageValues.get("navi-tools.navigation.v1"),
        previousStorage
    );
    assert.match(app.elements.ioMessage.textContent, /Could not save/);
});

test("FIX tool places named, draggable FIX points only while active", () => {
    const app = createApp();
    app.click(0, 0);
    assert.equal(app.markers.length, 0);
    app.select("fixTool");
    app.click(0, 0);
    app.click(1, 2);

    assert.equal(app.markers.length, 2);
    assert.equal(app.markers[0].options.draggable, true);
    assert.equal(app.markers[0].icon.className, "navigation-point navigation-point-fix");
    assert.equal(app.markers[1].options.alt, "FIX 2");
    assert.equal(
        app.markers[1].icon.html,
        '<span class="navigation-point-label">FIX 2</span>' +
            '<span class="navigation-point-position">N 01° 00.0\' E 002° 00.0\'</span>'
    );
    assert.equal(app.lines.length, 0);
    assert.equal(app.text(), "");
    assert.equal(app.elements.pointLabel.value, "FIX 2");
    assert.equal(app.elements.pointSymbol.value, "circle");
    assert.equal(app.elements.pointSymbolField.hidden, false);
});

test("FIX symbols can be selected, saved, restored, and default when omitted", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(1, 2);

    app.elements.pointSymbol.value = "square";
    app.elements.pointSymbol.listeners.change({ preventDefault() {} });
    assert.match(app.markers[0].icon.className, /navigation-point-symbol-square/);
    assert.equal(
        JSON.parse(app.storageValues.get("navi-tools.navigation.v1"))
            .points[0].fixSymbol,
        "square"
    );

    app.elements.pointSymbol.value = "triangle";
    app.elements.pointSymbol.listeners.change({ preventDefault() {} });
    assert.match(app.markers[0].icon.className, /navigation-point-symbol-triangle/);

    const restored = createApp({ storageValues: app.storageValues });
    restored.markers[0].fire("click");
    assert.equal(restored.elements.pointSymbol.value, "triangle");
    assert.match(restored.markers[0].icon.className, /navigation-point-symbol-triangle/);

    const legacyState = JSON.parse(
        app.storageValues.get("navi-tools.navigation.v1")
    );
    delete legacyState.points[0].fixSymbol;
    const legacyStorage = new Map([
        ["navi-tools.navigation.v1", JSON.stringify(legacyState)]
    ]);
    const legacy = createApp({ storageValues: legacyStorage });
    legacy.markers[0].fire("click");
    assert.equal(legacy.elements.pointSymbol.value, "circle");
    assert.equal(
        legacy.markers[0].icon.className,
        "navigation-point navigation-point-fix navigation-point-selected"
    );

    legacyState.points[0].fixSymbol = "unknown";
    const unknownSymbolStorage = new Map([
        ["navi-tools.navigation.v1", JSON.stringify(legacyState)]
    ]);
    const unknownSymbol = createApp({ storageValues: unknownSymbolStorage });
    unknownSymbol.markers[0].fire("click");
    assert.equal(unknownSymbol.elements.pointSymbol.value, "circle");
    assert.equal(
        unknownSymbol.markers[0].icon.className,
        "navigation-point navigation-point-fix navigation-point-selected"
    );
});

test("DR is enabled for a selected point and creates a named DR leg", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    assert.equal(app.elements.drTool.disabled, false);

    app.select("drTool");
    assert.equal(app.elements.drPopup.hidden, false);
    assert.equal(app.elements.drStartLabel.textContent, "FIX 1");
    assert.equal(app.elements.drBearing.value, "");
    assert.equal(app.elements.drDistance.value, "");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "60.04";
    app.submit("drForm");

    assert.equal(app.elements.drPopup.hidden, true);
    assert.equal(app.markers.length, 2);
    assert.equal(app.markers[1].options.draggable, false);
    assert.equal(app.markers[1].options.alt, "DR 1");
    assert.equal(app.markers[1].icon.className, "navigation-point navigation-point-dr navigation-point-selected");
    assert.equal(app.elements.pointSymbolField.hidden, true);
    assert.equal(app.lines.length, 1);
    assert.equal(app.lines[0].latlngs[0].lat, 0);
    assert.ok(Math.abs(app.lines[0].latlngs[1].lng - 1) < 0.001);
    assert.equal(app.elements.pointLabel.value, "DR 1");
    assert.equal(app.elements.drTool.disabled, false);
});

test("Calc EP is available only for DR points", () => {
    const app = createApp();
    assert.equal(app.elements.epTool.disabled, true);

    app.select("fixTool");
    app.click(0, 0);
    assert.equal(app.elements.epTool.disabled, true);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "10";
    app.submit("drForm");
    assert.equal(app.elements.epTool.disabled, false);

    app.markers[0].fire("click");
    assert.equal(app.elements.epTool.disabled, true);
});

test("Calc EP robustly fits selected celestial LOPs and persists a new FIX", () => {
    const app = createApp();
    const target = { lat: 0, lng: 0 };
    const addSight = (name, lopCenter, bearing) => {
        const apPosition = destinationPosition(
            lopCenter,
            (bearing + 180) % 360,
            10
        );
        app.select("fixTool");
        app.click(apPosition.lat, apPosition.lng);
        app.select("intTool");
        app.elements.intName.value = name;
        app.elements.intBearing.value = String(bearing);
        app.elements.intDistance.value = "10";
        app.submit("intForm");
    };

    addSight("Northbound 1", target, 0);
    addSight("Eastbound 1", target, 90);
    addSight("Southbound 1", target, 180);
    addSight("Westbound 1", target, 270);
    addSight("Outlier", destinationPosition(target, 0, 30), 0);

    app.select("fixTool");
    app.click(target.lat, target.lng);
    app.select("drTool");
    app.elements.drBearing.value = "180";
    app.elements.drDistance.value = "10";
    app.submit("drForm");

    const drPoint = app.markers[app.markers.length - 1];
    assert.equal(app.elements.epTool.disabled, false);
    app.select("epTool");
    assert.equal(app.elements.epDialog.open, true);
    assert.equal(app.elements.epLopItems.children.length, 5);
    const lopChoices = app.elements.epLopItems.children;
    assert.deepEqual(
        lopChoices.map(item => item.children[1].textContent),
        ["Outlier", "Westbound 1", "Southbound 1", "Eastbound 1", "Northbound 1"]
    );
    assert.equal(
        lopChoices.every(item => !item.children[0].checked),
        true
    );
    assert.equal(app.elements.epHuberCutoff.value, "1");
    app.elements.epHuberCutoff.value = "0.5";
    lopChoices.forEach(item => {
        item.children[0].checked = true;
    });
    app.submit("epForm");

    assert.equal(app.elements.epDialog.open, false);
    assert.equal(app.markers.length, 8);
    const epPoint = app.markers[app.markers.length - 1];
    assert.equal(epPoint.options.alt, "FIX 7");
    assert.equal(epPoint.options.draggable, true);
    assert.ok(distanceInNM(epPoint.getLatLng(), target) < 1);
    const epBearingLine = app.lines.find(
        line => line.options.className === "navigation-line navigation-line-bearing"
    );
    assert.equal(
        epBearingLine.options.className,
        "navigation-line navigation-line-bearing"
    );
    assert.ok(
        distanceInNM(epBearingLine.latlngs[0], drPoint.getLatLng()) < 0.01
    );
    assert.equal(epBearingLine.latlngs[1], epPoint.getLatLng());
    assert.equal(app.elements.pointLabel.value, "FIX 7");
    const saved = JSON.parse(
        app.storageValues.get("navi-tools.navigation.v1")
    );
    assert.equal(saved.points.filter(point => point.type === "FIX").length, 7);
    assert.equal(saved.bearingLines.length, 1);
    assert.equal(saved.bearingLines[0].fixPointId, "point-8");
    assert.deepEqual(
        [saved.points[saved.points.length - 1].lat,
            saved.points[saved.points.length - 1].lng],
        [epPoint.getLatLng().lat, epPoint.getLatLng().lng]
    );

    const restored = createApp({ storageValues: app.storageValues });
    assert.equal(restored.markers.length, 8);
    const restoredBearingLine = restored.lines.find(
        line => line.options.className === "navigation-line navigation-line-bearing"
    );
    assert.ok(restoredBearingLine);
    assert.ok(
        distanceInNM(
            restoredBearingLine.latlngs[0],
            restored.markers.find(marker => marker.options.alt === "DR 1")
                .getLatLng()
        ) < 0.01
    );
    assert.equal(
        restored.markers.find(marker => marker.options.alt === "FIX 7")
            .options.alt,
        "FIX 7"
    );
});

test("Calc EP projects the DR onto a single selected LOP", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "0";
    app.elements.drDistance.value = "1";
    app.submit("drForm");
    const drPoint = app.markers[1].getLatLng();
    const lopCenter = destinationPosition(drPoint, 90, 10);
    const apPosition = destinationPosition(lopCenter, 225, 5);

    app.select("fixTool");
    app.click(apPosition.lat, apPosition.lng);
    app.select("intTool");
    app.elements.intName.value = "Single LOP";
    app.elements.intBearing.value = "45";
    app.elements.intDistance.value = "5";
    app.submit("intForm");

    app.markers[1].fire("click");
    app.select("epTool");
    assert.equal(app.elements.epLopItems.children.length, 1);
    assert.equal(app.elements.epLopItems.children[0].children[0].checked, false);
    app.elements.epLopItems.children[0].children[0].checked = true;
    app.submit("epForm");

    const epPoint = app.markers[app.markers.length - 1];
    const expectedPosition = destinationPosition(drPoint, 45, 10 / Math.sqrt(2));
    assert.equal(epPoint.options.alt, "FIX 3");
    assert.ok(distanceInNM(epPoint.getLatLng(), expectedPosition) < 0.01);
    assert.ok(
        Math.abs(distanceInNM(epPoint.getLatLng(), drPoint) - 10 / Math.sqrt(2)) <
            0.01
    );
});

test("Calc EP settings are saved per DR and round-trip through IN/OUT", () => {
    const app = createApp();
    const target = { lat: 12, lng: 34 };
    const addSight = (name, bearing) => {
        const apPosition = destinationPosition(
            target,
            (bearing + 180) % 360,
            5
        );
        app.select("fixTool");
        app.click(apPosition.lat, apPosition.lng);
        app.select("intTool");
        app.elements.intName.value = name;
        app.elements.intBearing.value = String(bearing);
        app.elements.intDistance.value = "5";
        app.submit("intForm");
    };
    addSight("Alpha", 0);
    addSight("Bravo", 90);

    app.select("fixTool");
    app.click(target.lat, target.lng);
    app.select("drTool");
    app.elements.drBearing.value = "0";
    app.elements.drDistance.value = "10";
    app.submit("drForm");
    const drMarker = app.markers.find(marker => marker.options.alt === "DR 1");
    drMarker.fire("click");
    app.select("epTool");

    const choiceForName = name => app.elements.epLopItems.children.find(
        item => item.children[1].textContent === name
    ).children[0];
    choiceForName("Bravo").checked = true;
    app.elements.epHuberCutoff.value = "2.5";
    app.submit("epForm");

    let saved = JSON.parse(
        app.storageValues.get("navi-tools.navigation.v1")
    );
    const drId = saved.points.find(
        point => point.type === "DR" && point.label === "DR 1"
    ).id;
    const alphaLopId = saved.intercepts.find(
        intercept => intercept.starName === "Alpha"
    ).id;
    assert.deepEqual(saved.epCalculations, [{
        drPointId: drId,
        selectedLopIds: [
            saved.intercepts.find(intercept => intercept.starName === "Bravo").id
        ],
        huberCutoffNM: 2.5
    }]);

    drMarker.fire("click");
    app.select("epTool");
    assert.equal(choiceForName("Alpha").checked, false);
    assert.equal(choiceForName("Bravo").checked, true);
    assert.equal(app.elements.epHuberCutoff.value, "2.5");
    choiceForName("Alpha").checked = true;
    choiceForName("Bravo").checked = false;
    app.elements.epHuberCutoff.value = "3.25";
    app.submit("epForm");

    saved = JSON.parse(app.storageValues.get("navi-tools.navigation.v1"));
    assert.deepEqual(saved.epCalculations, [{
        drPointId: drId,
        selectedLopIds: [alphaLopId],
        huberCutoffNM: 3.25
    }]);
    app.select("ioTool");
    const exportedJson = app.elements.ioText.value;
    assert.deepEqual(JSON.parse(exportedJson).epCalculations, saved.epCalculations);

    const invalidImport = createApp();
    invalidImport.select("ioTool");
    const invalidSettings = JSON.parse(exportedJson);
    invalidSettings.epCalculations[0].selectedLopIds = ["line-999"];
    invalidImport.editIoText(JSON.stringify(invalidSettings));
    invalidImport.elements.ioActivate.onclick();
    assert.match(
        invalidImport.elements.ioMessage.textContent,
        /EP calculation settings/
    );
    assert.equal(invalidImport.markers.length, 0);

    const imported = createApp();
    imported.select("ioTool");
    imported.editIoText(exportedJson);
    imported.elements.ioActivate.onclick();
    assert.match(imported.text(), /Navigation data activated/);
    imported.markers.find(marker => marker.options.alt === "DR 1").fire("click");
    imported.select("epTool");
    const importedChoiceForName = name =>
        imported.elements.epLopItems.children.find(
            item => item.children[1].textContent === name
        ).children[0];
    assert.equal(importedChoiceForName("Alpha").checked, true);
    assert.equal(importedChoiceForName("Bravo").checked, false);
    assert.equal(imported.elements.epHuberCutoff.value, "3.25");

    imported.elements.epCancel.onclick();
    imported.lines.find(
        line => line.options.className === "navigation-line navigation-line-intercept-lop"
    ).fire("click");
    imported.deleteKey();
    const afterLopDelete = JSON.parse(
        imported.storageValues.get("navi-tools.navigation.v1")
    );
    assert.deepEqual(afterLopDelete.epCalculations[0].selectedLopIds, []);
    const restoredAfterLopDelete = createApp({
        storageValues: imported.storageValues
    });
    assert.doesNotMatch(restoredAfterLopDelete.text(), /Navigation data load failed/);

    imported.markers.find(marker => marker.options.alt === "DR 1").fire("click");
    imported.deleteKey();
    const afterDrDelete = JSON.parse(
        imported.storageValues.get("navi-tools.navigation.v1")
    );
    assert.deepEqual(afterDrDelete.epCalculations, []);
    const restoredAfterDrDelete = createApp({
        storageValues: imported.storageValues
    });
    assert.doesNotMatch(restoredAfterDrDelete.text(), /Navigation data load failed/);
});

test("Calc EP respects selected LOPs and reports parallel lines", () => {
    const app = createApp();
    const addSight = (name, latitude) => {
        app.select("fixTool");
        app.click(latitude, 0);
        app.select("intTool");
        app.elements.intName.value = name;
        app.elements.intBearing.value = "0";
        app.elements.intDistance.value = "5";
        app.submit("intForm");
    };
    addSight("First", 0);
    addSight("Second", 1);
    app.select("fixTool");
    app.click(0, 1);
    app.select("intTool");
    app.elements.intName.value = "Perpendicular";
    app.elements.intBearing.value = "90";
    app.elements.intDistance.value = "5";
    app.submit("intForm");

    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "10";
    app.submit("drForm");
    const pointCount = app.markers.length;

    app.select("epTool");
    const choiceForName = name => {
        const item = app.elements.epLopItems.children.find(
            candidate => candidate.children[1].textContent === name
        );
        return item.children[0];
    };
    choiceForName("First").checked = true;
    choiceForName("Second").checked = true;
    choiceForName("Perpendicular").checked = false;
    app.submit("epForm");
    assert.match(app.elements.epMessage.textContent, /parallel/);
    assert.equal(app.markers.length, pointCount);
    assert.equal(app.elements.epDialog.open, true);

    choiceForName("Perpendicular").checked = true;
    choiceForName("Second").checked = false;
    app.submit("epForm");
    assert.equal(app.elements.epDialog.open, false);
    assert.equal(app.markers.length, pointCount + 1);
    assert.equal(app.markers[app.markers.length - 1].options.draggable, true);
});

test("GCR and INT are available from a selected DR point", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "60";
    app.submit("drForm");

    const drPoint = app.markers[1];
    assert.equal(app.elements.gcrTool.disabled, false);
    assert.equal(app.elements.intTool.disabled, false);

    app.select("gcrTool");
    assert.match(app.text(), /Great Circle Route from DR 1/);
    app.click(1, 2);
    assert.equal(app.lines[1].options.className, "navigation-line navigation-line-gcr");
    assert.equal(app.lines[1].options.color, undefined);
    assert.ok(Math.abs(app.lines[1].latlngs[0].lat - drPoint.getLatLng().lat) < 1e-10);
    assert.ok(Math.abs(app.lines[1].latlngs[0].lng - drPoint.getLatLng().lng) < 1e-10);
    const saved = JSON.parse(app.storageValues.get("navi-tools.navigation.v1"));
    assert.equal(saved.greatCircleRoutes[0].startPointId, "point-2");

    drPoint.fire("click");
    app.select("intTool");
    assert.equal(app.elements.intPopup.hidden, false);
    assert.equal(app.elements.intFixLabel.textContent, "DR 1");
    app.elements.intName.value = "Sirius";
    app.elements.intBearing.value = "25";
    app.elements.intDistance.value = "12.5";
    app.submit("intForm");

    assert.equal(app.interceptStars.length, 1);
    const restored = createApp({ storageValues: app.storageValues });
    assert.equal(restored.interceptStars.length, 1);
    assert.equal(restored.lines.length, 4);
});

test("BRG TO creates a dashed 5 nm line ending at the selected FIX", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    const fix = app.markers[0];

    assert.equal(app.elements.brgToTool.disabled, false);
    app.select("brgToTool");
    assert.equal(app.elements.brgToPopup.hidden, false);
    assert.equal(app.elements.brgToFixLabel.textContent, "FIX 1");
    app.elements.brgToBearing.value = "90";
    app.submit("brgToForm");

    const line = app.lines[0];
    assert.equal(app.elements.brgToPopup.hidden, true);
    assert.equal(line.options.className, "navigation-line navigation-line-bearing");
    assert.equal(line.options.color, undefined);
    assert.equal(line.options.weight, undefined);
    assert.equal(line.options.dashArray, undefined);
    assert.equal(line.element.classList.contains("navigation-line-selected"), true);
    assert.ok(Math.abs(line.latlngs[0].lng + 5 / 60) < 0.001);
    assert.equal(line.latlngs[1], fix.getLatLng());
    assert.equal(app.bearingHandles.length, 1);
    assert.equal(app.bearingHandles[0].options.icon.iconSize[0] < 22, true);
    assert.equal(app.bearingHandles[0].options.zIndexOffset, 1000);
    assert.equal(app.elements.lineTitle.textContent, "BRG TO line");
    assert.equal(app.elements.lineBearing.value, 90);
    assert.equal(app.elements.lineDistance.value, 5);
    assert.match(app.annotations[0].icon.html, /line-annotation-bearing">090°/);
    assert.match(app.annotations[0].icon.html, /line-annotation-distance">5\.0 nm/);
});

test("BRG TO handle changes length on its fixed bearing and line edits recalculate it", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("brgToTool");
    app.elements.brgToBearing.value = "90";
    app.submit("brgToForm");

    const handle = app.bearingHandles[0];
    const originalStart = app.lines[0].latlngs[0];
    handle.dragTo({ lat: 0.05, lng: -0.1 });
    handle.endDrag();
    assert.ok(Math.abs(handle.getLatLng().lat) < 1e-10);
    assert.ok(handle.getLatLng().lng < originalStart.lng);
    assert.equal(app.lines[0].latlngs[0], handle.getLatLng());
    assert.equal(app.elements.lineDistance.value > 5, true);
    assert.equal(app.lines[0].latlngs[1], app.markers[0].getLatLng());

    app.lines[0].fire("click");
    assert.equal(app.lines[0].element.classList.contains("navigation-line-selected"), true);
    app.elements.lineBearing.value = "180";
    app.elements.lineDistance.value = "10";
    app.submit("lineInfo");
    assert.ok(app.lines[0].latlngs[0].lat > 0);
    assert.equal(app.lines[0].latlngs[1], app.markers[0].getLatLng());
    assert.match(app.annotations[0].icon.html, /line-annotation-bearing">180°/);
    assert.match(app.annotations[0].icon.html, /line-annotation-distance">10\.0 nm/);
});

test("moving a FIX moves attached BRG TO geometry without changing its bearing or length", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("brgToTool");
    app.elements.brgToBearing.value = "90";
    app.submit("brgToForm");
    const line = app.lines[0];
    const handle = app.bearingHandles[0];
    const originalDistance = app.elements.lineDistance.value;

    app.markers[0].dragTo({ lat: 5, lng: 10 });
    assert.equal(line.latlngs[1], app.markers[0].getLatLng());
    assert.equal(handle.getLatLng(), line.latlngs[0]);
    assert.ok(Math.abs(handle.getLatLng().lat - 5) < 0.001);
    assert.equal(app.elements.lineDistance.value, originalDistance);
    app.endDrag(0);
    assert.match(app.annotations[0].icon.html, /line-annotation-bearing">090°/);
});

test("BRG TO persists, deletes independently, and is removed with its FIX", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(1, 2);
    app.select("brgToTool");
    app.elements.brgToBearing.value = "45";
    app.submit("brgToForm");

    const savedWithBearingLine = new Map(app.storageValues);
    const restored = createApp({ storageValues: app.storageValues });
    assert.equal(restored.markers.length, 1);
    assert.equal(restored.lines.length, 1);
    assert.equal(restored.bearingHandles.length, 1);
    assert.equal(restored.lines[0].options.className, "navigation-line navigation-line-bearing");
    restored.lines[0].fire("click");
    restored.deleteKey();
    assert.equal(restored.markers.length, 1);
    assert.equal(restored.lines.length, 1);
    const afterLineDelete = createApp({ storageValues: restored.storageValues });
    assert.equal(afterLineDelete.markers.length, 1);
    assert.equal(afterLineDelete.lines.length, 0);

    const withBearingLine = createApp({ storageValues: savedWithBearingLine });
    withBearingLine.markers[0].fire("click");
    withBearingLine.deleteKey();
    assert.match(withBearingLine.confirmations[0], /attached BRG TO line/);
    const afterFixDelete = createApp({ storageValues: withBearingLine.storageValues });
    assert.equal(afterFixDelete.markers.length, 0);
    assert.equal(afterFixDelete.lines.length, 0);
});

test("BRG TO rejects invalid bearings", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("brgToTool");
    app.elements.brgToBearing.value = "361";
    app.submit("brgToForm");

    assert.equal(app.elements.brgToPopup.hidden, false);
    assert.match(app.elements.brgToError.textContent, /bearing/);
    assert.equal(app.lines.length, 0);
});

test("INT plots a positive intercept, star, arrow label, and perpendicular LOP", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    assert.equal(app.elements.intTool.disabled, false);
    app.select("intTool");
    assert.equal(app.elements.intPopup.hidden, false);
    assert.equal(app.elements.intFixLabel.textContent, "FIX 1");
    app.elements.intName.value = "Sirius";
    app.elements.intBearing.value = "25";
    app.elements.intDistance.value = "12.5";
    app.submit("intForm");

    assert.equal(app.elements.intPopup.hidden, true);
    assert.equal(app.elements.interceptInfo.hidden, false);
    assert.equal(app.elements.interceptName.value, "Sirius");
    assert.equal(app.elements.interceptBearing.value, 25);
    assert.equal(app.elements.interceptDistance.value, 12.5);
    assert.equal(app.lines.length, 2);
    assert.equal(app.lines[0].options.className, "navigation-line navigation-line-intercept-arrow");
    assert.equal(app.lines[1].options.className, "navigation-line navigation-line-intercept-lop");
    assert.equal(app.interceptStars.length, 1);
    assert.match(app.interceptStars[0].options.icon.html, /★/);
    assert.match(app.interceptStars[0].options.icon.html, /Sirius/);
    assert.equal(app.interceptStars[0].options.interactive, false);
    assert.equal(app.interceptStars[0].options.draggable, undefined);
    const arrowAnnotation = app.annotations.find(marker =>
        marker.options.icon.className === "intercept-line-annotation-icon"
    );
    assert.match(arrowAnnotation.options.icon.html, /025°/);
    assert.match(arrowAnnotation.options.icon.html, /12\.5 nm TOWARDS/);
    assert.equal(app.interceptHandles.length, 3);
    const lop = app.lines[1];
    assert.ok(Math.abs(distanceInNM(lop.latlngs[0], lop.latlngs[1]) - 2) < 0.001);
    const lopDeltaX = lop.latlngs[1].lng - lop.latlngs[0].lng;
    const lopDeltaY = lop.latlngs[1].lat - lop.latlngs[0].lat;
    const bearingRadians = 25 * Math.PI / 180;
    assert.ok(Math.abs(
        lopDeltaX * Math.sin(bearingRadians) +
        lopDeltaY * Math.cos(bearingRadians)
    ) < 0.000001);
    const lopLabels = app.annotations.filter(marker =>
        marker.options.icon.className === "intercept-lop-label-icon"
    );
    assert.equal(lopLabels.length, 1);
    const lopLabel = lopLabels[0];
    assert.match(lopLabel.options.icon.html, /LOP: Sirius/);
    assert.match(lopLabel.options.icon.html, /rotate\(/);
    assert.match(lopLabel.options.icon.html, /line-annotation-flipped/);
    const start = lop.latlngs[0];
    const end = lop.latlngs[1];
    const startScore = start.lng + (85 - start.lat);
    const endScore = end.lng + (85 - end.lat);
    const selectedEnd = startScore <= endScore ? start : end;
    const otherEnd = selectedEnd === start ? end : start;
    const expectedLabel = {
        lat: (3 * selectedEnd.lat + otherEnd.lat) / 4,
        lng: (3 * selectedEnd.lng + otherEnd.lng) / 4
    };
    assert.ok(Math.abs(lopLabel.latlng.lat - expectedLabel.lat) < 1e-8);
    assert.ok(Math.abs(lopLabel.latlng.lng - expectedLabel.lng) < 1e-8);

    const iconHistoryLength = lopLabel.iconHistory.length;
    app.fireMapEvent("zoomend");
    assert.equal(lopLabel.iconHistory.length, iconHistoryLength + 1);
});

test("INT AWAY adds an opposite dashed line, and any INT line opens editable sight data", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("intTool");
    app.elements.intName.value = "Vega";
    app.elements.intBearing.value = "25";
    app.elements.intDistance.value = "-12.5";
    app.submit("intForm");

    assert.equal(app.lines.length, 3);
    assert.equal(app.lines[0].options.className, "navigation-line navigation-line-intercept-arrow");
    assert.equal(app.lines[1].options.className, "navigation-line navigation-line-intercept-away");
    assert.equal(app.lines[2].options.className, "navigation-line navigation-line-intercept-lop");
    assert.ok(app.lines[0].latlngs[1].lat > 0);
    assert.ok(app.lines[1].latlngs[1].lat < 0);
    const awayAnnotation = app.annotations.find(marker =>
        marker.options.icon.className === "intercept-line-annotation-icon"
    );
    assert.match(awayAnnotation.options.icon.html, /025°/);
    assert.match(awayAnnotation.options.icon.html, /12\.5 nm AWAY/);
    assert.match(app.interceptStars[0].options.icon.html, /Vega/);

    app.lines[2].fire("click");
    assert.equal(app.lines.every(line =>
        line.element.classList.contains("navigation-line-selected")
    ), true);
    assert.equal(app.elements.interceptInfo.hidden, false);
    assert.equal(app.elements.interceptName.value, "Vega");
    assert.equal(app.elements.interceptDistance.value, -12.5);
    app.elements.interceptName.value = "Altair";
    app.elements.interceptBearing.value = "90";
    app.elements.interceptDistance.value = "8.25";
    app.submit("interceptInfo");

    assert.equal(app.lines.length, 3);
    assert.equal(app.layers.has(app.lines[1]), false);
    assert.match(app.interceptStars[0].options.icon.html, /Altair/);
    assert.ok(app.lines[0].latlngs[1].lng > 0);
    const towardsAnnotation = app.annotations.find(marker =>
        marker.options.icon.className === "intercept-line-annotation-icon"
    );
    assert.match(towardsAnnotation.options.icon.html, /090°/);
    assert.match(towardsAnnotation.options.icon.html, /8\.3 nm TOWARDS/);
    assert.equal(app.elements.interceptBearing.value, 90);
    assert.equal(app.elements.interceptDistance.value, 8.25);
});

test("INT arrow and LOP handles change only their own lengths", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("intTool");
    app.elements.intName.value = "Rigel";
    app.elements.intBearing.value = "0";
    app.elements.intDistance.value = "10";
    app.submit("intForm");
    const originalArrowEnd = app.lines[0].latlngs[1];
    const originalLopStart = app.lines[1].latlngs[0];

    app.interceptHandles[0].dragTo({ lat: 0.3, lng: 0.1 });
    app.interceptHandles[0].endDrag();
    assert.ok(app.lines[0].latlngs[1].lat > originalArrowEnd.lat);
    assert.ok(Math.abs(app.lines[0].latlngs[1].lng) < 1e-8);
    assert.equal(app.lines[1].latlngs[0].lat, originalLopStart.lat);

    app.interceptHandles[1].dragTo({ lat: 0.2, lng: 0.2 });
    app.interceptHandles[1].endDrag();
    assert.ok(app.lines[1].latlngs[0].lng > originalLopStart.lng);
    assert.equal(app.lines[1].latlngs[1].lng < 0, true);
    const originalLopEnd = app.lines[1].latlngs[1];
    app.interceptHandles[2].dragTo({ lat: -0.2, lng: -0.1 });
    app.interceptHandles[2].endDrag();
    assert.ok(app.lines[1].latlngs[1].lng < originalLopEnd.lng);
    assert.match(app.annotations.find(marker =>
        marker.options.icon.className === "intercept-line-annotation-icon"
    ).options.icon.html, /10\.0 nm TOWARDS/);
});

test("INT metadata, adjustable geometry, and counters persist across reloads", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(1, 2);
    app.select("intTool");
    app.elements.intName.value = "Polaris";
    app.elements.intBearing.value = "360";
    app.elements.intDistance.value = "-4.75";
    app.submit("intForm");
    app.interceptHandles[0].dragTo({ lat: 1.1, lng: 2 });
    app.interceptHandles[0].endDrag();
    app.interceptHandles[2].dragTo({ lat: 1.02, lng: 2.05 });
    app.interceptHandles[2].endDrag();

    const saved = JSON.parse(app.storageValues.get("navi-tools.navigation.v1"));
    assert.equal(saved.intercepts[0].bearing, 0);
    assert.equal(saved.intercepts[0].interceptNM, -4.75);
    assert.notEqual(saved.intercepts[0].arrowLengthNM, 1.5);
    assert.notEqual(saved.intercepts[0].lopNegativeNM, 1);

    const restored = createApp({ storageValues: app.storageValues });
    assert.equal(restored.markers.length, 1);
    assert.equal(restored.lines.length, 3);
    assert.match(restored.interceptStars[0].options.icon.html, /Polaris/);
    assert.equal(restored.interceptHandles.length, 3);
    const restoredAnnotation = restored.annotations.find(marker =>
        marker.options.icon.className === "intercept-line-annotation-icon"
    );
    assert.match(restoredAnnotation.options.icon.html, /000°/);
    assert.match(restoredAnnotation.options.icon.html, /4\.8 nm AWAY/);
});

test("editing the AP FIX position recalculates all attached INT geometry", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("intTool");
    app.elements.intName.value = "Arcturus";
    app.elements.intBearing.value = "90";
    app.elements.intDistance.value = "5";
    app.submit("intForm");
    const originalArrowStart = app.lines[0].latlngs[0];

    app.markers[0].fire("click");
    app.elements.pointLabel.value = "AP";
    app.elements.pointPosition.value = "N 10° 00.000' - E 020° 00.000'";
    app.submit("pointInfo");

    assert.equal(app.lines[0].latlngs[0], app.markers[0].getLatLng());
    assert.ok(Math.abs(app.lines[0].latlngs[0].lat - originalArrowStart.lat) > 1);
    assert.equal(app.interceptStars[0].latlng, app.interceptHandles[0].latlng);
    assert.match(app.interceptStars[0].options.icon.html, /Arcturus/);
});

test("deleting any INT line removes its sight group but keeps the AP FIX", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("intTool");
    app.elements.intName.value = "Deneb";
    app.elements.intBearing.value = "180";
    app.elements.intDistance.value = "-3";
    app.submit("intForm");
    const fix = app.markers[0];

    app.lines[2].fire("click");
    app.deleteKey();
    assert.match(app.confirmations[0], /all INT lines and the star/);
    assert.equal(app.lines.every(line => !app.layers.has(line)), true);
    assert.equal(app.interceptHandles.every(handle => !app.layers.has(handle)), true);
    assert.equal(app.layers.has(app.interceptStars[0]), false);
    assert.equal(app.layers.has(fix), true);
    assert.equal(app.text(), "INT lines deleted");
    const restored = createApp({ storageValues: app.storageValues });
    assert.equal(restored.markers.length, 1);
    assert.equal(restored.lines.length, 0);
});

test("deleting the AP FIX confirms and removes its attached INT sight", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("intTool");
    app.elements.intName.value = "Spica";
    app.elements.intBearing.value = "270";
    app.elements.intDistance.value = "2";
    app.submit("intForm");
    const fix = app.markers[0];
    const star = app.interceptStars[0];

    fix.fire("click");
    app.deleteKey();
    assert.match(app.confirmations[0], /attached INT sight/);
    assert.equal(app.layers.has(fix), false);
    assert.equal(app.layers.has(star), false);
    assert.equal(app.lines.every(line => !app.layers.has(line)), true);
    const restored = createApp({ storageValues: app.storageValues });
    assert.equal(restored.markers.length, 0);
    assert.equal(restored.lines.length, 0);
});

test("cancelling INT deletion and invalid saved INT data preserve the AP and stored graph", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("intTool");
    app.elements.intName.value = "Capella";
    app.elements.intBearing.value = "45";
    app.elements.intDistance.value = "3";
    app.submit("intForm");
    app.lines[0].fire("click");
    app.setConfirmResult(false);
    app.deleteKey();
    assert.equal(app.layers.has(app.markers[0]), true);
    assert.equal(app.lines.every(line => app.layers.has(line)), true);

    const storedBeforeInvalidRestore = app.storageValues.get("navi-tools.navigation.v1");
    const corrupted = JSON.parse(storedBeforeInvalidRestore);
    corrupted.intercepts[0].bearing = -1;
    app.storageValues.set("navi-tools.navigation.v1", JSON.stringify(corrupted));
    const invalidRestore = createApp({ storageValues: app.storageValues });
    assert.equal(invalidRestore.markers.length, 0);
    assert.match(invalidRestore.text(), /Navigation data load failed/);
    assert.equal(
        app.storageValues.get("navi-tools.navigation.v1"),
        JSON.stringify(corrupted)
    );
});

test("INT rejects missing names, invalid bearings, and nonnumeric distances", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("intTool");
    app.elements.intName.value = "";
    app.elements.intBearing.value = "361";
    app.elements.intDistance.value = "10";
    app.submit("intForm");
    assert.equal(app.elements.intPopup.hidden, false);
    assert.match(app.elements.intError.textContent, /star name/);
    assert.equal(app.lines.length, 0);

    app.elements.intName.value = "Mira";
    app.elements.intBearing.value = "10";
    app.elements.intDistance.value = "not-a-number";
    app.submit("intForm");
    assert.equal(app.lines.length, 0);
});

test("INT escapes the star name in the star marker and both LOP labels", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("intTool");
    app.elements.intName.value = "<img src=x onerror=alert(1)>";
    app.elements.intBearing.value = "15";
    app.elements.intDistance.value = "1";
    app.submit("intForm");

    assert.match(app.interceptStars[0].options.icon.html, /&lt;img/);
    assert.doesNotMatch(app.interceptStars[0].options.icon.html, /<img/);
    const lopLabel = app.annotations.find(marker =>
        marker.options.icon.className === "intercept-lop-label-icon"
    );
    assert.match(lopLabel.options.icon.html, /&lt;img/);
    assert.doesNotMatch(lopLabel.options.icon.html, /<img/);
});

test("GCR connects a selected FIX to a new FIX with a dark-blue great-circle route", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    const startFix = app.markers[0];

    assert.equal(app.elements.gcrTool.disabled, false);
    app.select("gcrTool");
    assert.match(app.text(), /final FIX for a Great Circle Route/);
    app.click(60, 60);

    const endFix = app.markers[1];
    const route = app.lines[0];
    assert.equal(endFix.options.alt, "FIX 2");
    assert.equal(endFix.options.draggable, true);
    assert.equal(route.options.className, "navigation-line navigation-line-gcr");
    assert.equal(route.options.color, undefined);
    assert.ok(route.latlngs.length > 2);
    assert.ok(route.latlngs[Math.floor(route.latlngs.length / 2)].lat > 30);
    assert.ok(Math.abs(route.latlngs[0].lat - startFix.getLatLng().lat) < 1e-10);
    assert.equal(route.latlngs[0].lng, startFix.getLatLng().lng);
    assert.ok(Math.abs(route.latlngs.at(-1).lat - endFix.getLatLng().lat) < 1e-10);
    assert.equal(route.latlngs.at(-1).lng, endFix.getLatLng().lng);
    assert.equal(app.elements.gcrTool.disabled, false);
});

test("selected GCR shows distance and endpoint headings with a blue aligned map label", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("gcrTool");
    app.click(0, 10);

    const route = app.lines[0];
    const annotations = app.annotations.filter(marker =>
        marker.options.icon.className === "gcr-annotation-icon"
    );
    assert.equal(annotations.length, 2);
    assert.match(annotations[0].icon.html, /gcr-annotation-heading">090°/);
    assert.match(annotations[1].icon.html, /gcr-annotation-heading">090°/);
    annotations.forEach(annotation => {
        assert.match(annotation.icon.html, /gcr-annotation-distance">600\.4 nm/);
        assert.match(annotation.icon.html, /rotate\(-?\d+\.\d{2}deg\)/);
        assert.doesNotMatch(annotation.icon.html, />(?:DEP|DEST) /);
    });
    assert.ok(annotations[0].latlng.lng < 2);
    assert.ok(annotations[1].latlng.lng > 8);
    const projectedGap = (annotation, fix) =>
        Math.abs(annotation.latlng.lng - fix.getLatLng().lng) *
        256 * 2 ** (app.viewport().zoom - 6);
    assert.ok(Math.abs(projectedGap(annotations[0], app.markers[0]) - 80) < 0.01);
    assert.ok(Math.abs(projectedGap(annotations[1], app.markers[1]) - 80) < 0.01);

    route.fire("click");
    assert.match(app.text(), /Length: 600\.4 nm/);
    assert.match(app.text(), /Departure heading: 090°/);
    assert.match(app.text(), /Arrival heading: 090°/);

    const previousIcons = annotations.map(annotation => annotation.icon);
    app.markers[1].dragTo({ lat: 0, lng: 20 });
    app.endDrag(1);
    annotations.forEach((annotation, index) => {
        assert.notEqual(annotation.icon, previousIcons[index]);
        assert.match(annotation.icon.html, /gcr-annotation-distance">1200\.8 nm/);
    });
    assert.match(app.text(), /Length: 1200\.8 nm/);

    app.setViewport(0, 10, 8);
    assert.ok(Math.abs(projectedGap(annotations[0], app.markers[0]) - 80) < 0.01);
    assert.ok(Math.abs(projectedGap(annotations[1], app.markers[1]) - 80) < 0.01);
});

test("moving either GCR endpoint recalculates the route and preserves the other endpoint", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(10, 20);
    app.select("gcrTool");
    app.click(40, 70);

    const [startFix, endFix] = app.markers;
    const route = app.lines[0];
    const originalEnd = endFix.getLatLng();
    startFix.dragTo({ lat: 15, lng: 25 });
    assert.ok(Math.abs(route.latlngs[0].lat - 15) < 1e-10);
    assert.equal(route.latlngs[0].lng, 25);
    assert.equal(endFix.getLatLng().lat, originalEnd.lat);
    assert.equal(endFix.getLatLng().lng, originalEnd.lng);

    const originalStart = startFix.getLatLng();
    endFix.dragTo({ lat: 45, lng: 75 });
    assert.equal(route.latlngs[0].lat, originalStart.lat);
    assert.equal(route.latlngs[0].lng, originalStart.lng);
    assert.ok(Math.abs(route.latlngs.at(-1).lat - 45) < 1e-10);
    assert.equal(route.latlngs.at(-1).lng, 75);
});

test("GCR routes persist across reloads and are removed when their FIX is deleted", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(1, 2);
    app.select("gcrTool");
    app.click(3, 4);

    const restored = createApp({ storageValues: app.storageValues });
    assert.equal(restored.markers.length, 2);
    assert.equal(restored.lines.length, 1);
    assert.equal(restored.lines[0].options.className, "navigation-line navigation-line-gcr");
    assert.equal(restored.lines[0].latlngs.length > 2, true);

    restored.markers[0].fire("click");
    restored.deleteKey();
    const routeAnnotations = restored.annotations.filter(marker =>
        marker.options.icon.className === "gcr-annotation-icon"
    );
    routeAnnotations.forEach(annotation =>
        assert.equal(restored.layers.has(annotation), false)
    );
    const afterDelete = createApp({ storageValues: restored.storageValues });
    assert.equal(afterDelete.markers.length, 1);
    assert.equal(afterDelete.lines.length, 0);
});

test("DR leg creation rejects invalid bearing or non-positive distance", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "361";
    app.elements.drDistance.value = "10";
    app.submit("drForm");

    assert.equal(app.elements.drPopup.hidden, false);
    assert.match(app.elements.drError.textContent, /bearing/);
    assert.equal(app.lines.length, 0);

    app.elements.drBearing.value = "";
    app.elements.drDistance.value = "10";
    app.submit("drForm");
    assert.equal(app.lines.length, 0);

    app.elements.drBearing.value = "0";
    app.elements.drDistance.value = "0";
    app.submit("drForm");
    assert.equal(app.lines.length, 0);
});

test("DR line annotations show centered bearing and distance labels", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "12";
    app.elements.drDistance.value = "2.56";
    app.submit("drForm");

    const annotation = app.annotations[0];
    assert.equal(annotation.options.interactive, false);
    assert.equal(annotation.latlng.lng, app.lines[0].latlngs[1].lng / 2);
    assert.match(annotation.icon.html, /line-annotation-bearing">012°/);
    assert.match(annotation.icon.html, /line-annotation-distance">2\.6 nm/);
    assert.match(annotation.icon.html, /rotate\(-\d+\.\d{2}deg\)/);
    assert.equal(app.layers.has(annotation), true);
});

test("DR annotations update after leg edits and keep labels upright westbound", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "2";
    app.submit("drForm");
    const annotation = app.annotations[0];

    app.lines[0].fire("click");
    app.elements.lineBearing.value = "270";
    app.elements.lineDistance.value = "4.25";
    app.submit("lineInfo");

    assert.match(annotation.icon.html, /line-annotation-bearing">270°/);
    assert.match(annotation.icon.html, /line-annotation-distance">4\.3 nm/);
    assert.match(annotation.icon.html, /line-annotation-flipped/);
    assert.equal(
        annotation.latlng.lng,
        (app.lines[0].latlngs[0].lng + app.lines[0].latlngs[1].lng) / 2
    );
});

test("a DR can start another leg and FIX movement propagates through the course", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "60";
    app.submit("drForm");
    app.select("drTool");
    assert.equal(app.elements.drBearing.value, "90");
    assert.equal(app.elements.drDistance.value, "60");
    app.elements.drBearing.value = "0";
    app.elements.drDistance.value = "60";
    app.submit("drForm");

    assert.equal(app.markers.length, 3);
    assert.equal(app.lines.length, 2);
    app.markers[0].dragTo({ lat: 10, lng: 20 });

    assert.ok(Math.abs(app.markers[1].getLatLng().lat - 10) < 0.003);
    assert.ok(Math.abs(app.markers[2].getLatLng().lat - 11) < 0.003);
    assert.ok(Math.abs(app.lines[0].latlngs[0].lng - 20) < 0.001);
    assert.equal(app.lines[1].latlngs[0], app.markers[1].getLatLng());
});

test("FIX dragging updates geometry immediately and defers label refresh until drag end", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "60";
    app.submit("drForm");

    const fixIconBeforeDrag = app.markers[0].icon;
    const drIconBeforeDrag = app.markers[1].icon;
    const annotationIconBeforeDrag = app.annotations[0].icon;
    app.markers[0].dragTo({ lat: 10, lng: 20 });

    assert.equal(app.markers[0].icon, fixIconBeforeDrag);
    assert.equal(app.markers[1].icon, drIconBeforeDrag);
    assert.equal(app.annotations[0].icon, annotationIconBeforeDrag);
    assert.equal(app.lines[0].latlngs[0].lat, 10);
    assert.ok(Math.abs(app.markers[1].getLatLng().lat - 10) < 0.003);

    app.endDrag(0);

    assert.notEqual(app.markers[0].icon, fixIconBeforeDrag);
    assert.notEqual(app.markers[1].icon, drIconBeforeDrag);
    assert.notEqual(app.annotations[0].icon, annotationIconBeforeDrag);
    assert.match(app.markers[0].icon.html, /N 10° 00\.0'/);
});

test("a FIX can branch into multiple DR legs and coordinate edits update both", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "60";
    app.submit("drForm");

    app.markers[0].fire("click");
    app.select("drTool");
    app.elements.drBearing.value = "0";
    app.elements.drDistance.value = "60";
    app.submit("drForm");
    assert.equal(app.lines.length, 2);

    app.markers[0].fire("click");
    app.elements.pointPosition.value = "N 10° 00.000' - E 020° 00.000'";
    app.submit("pointInfo");

    assert.ok(Math.abs(app.lines[0].latlngs[0].lat - 10) < 0.001);
    assert.ok(Math.abs(app.lines[1].latlngs[0].lng - 20) < 0.001);
    assert.ok(Math.abs(app.markers[1].getLatLng().lat - 10) < 0.003);
    assert.ok(Math.abs(app.markers[2].getLatLng().lat - 11) < 0.003);
});

test("point info formats coordinates as padded degrees and decimal minutes", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(-12.5, -3.25);

    assert.equal(
        app.elements.pointPosition.value,
        "S 12° 30.00' - W 003° 15.00'"
    );
});

test("FIX position edits parse formatted coordinates and reject invalid minutes", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.elements.pointPosition.value = "S 12° 30.500' - W 003° 15.250'";
    app.submit("pointInfo");

    assert.ok(Math.abs(app.markers[0].getLatLng().lat - (-12.5083333333)) < 0.000001);
    assert.ok(Math.abs(app.markers[0].getLatLng().lng - (-3.2541666667)) < 0.000001);
    assert.equal(
        app.elements.pointPosition.value,
        "S 12° 30.50' - W 003° 15.25'"
    );

    app.elements.pointPosition.value = "N 90° 00.001' - E 010° 00.000'";
    app.submit("pointInfo");
    assert.equal(app.markers[0].getLatLng().lat, -12.508333333333333);
    assert.match(app.text(), /format N 54°/);
});

test("FIX position parsing accepts flexible minute precision, optional separators, and east O", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);

    [
        ["N 12° 4.4' E 3° 5'", 12 + 4.4 / 60, 3 + 5 / 60],
        ["S 12° 4.40' - O 3° 5.00'", -(12 + 4.4 / 60), 3 + 5 / 60],
        ["N 12° 4.400' O 3°", 12 + 4.4 / 60, 3],
        ["S 12° W 3° 5.250'", -12, -(3 + 5.25 / 60)]
    ].forEach(([position, latitude, longitude]) => {
        app.elements.pointPosition.value = position;
        app.submit("pointInfo");
        assert.ok(Math.abs(app.markers[0].getLatLng().lat - latitude) < 1e-10);
        assert.ok(Math.abs(app.markers[0].getLatLng().lng - longitude) < 1e-10);
    });

    assert.equal(app.elements.pointPosition.value, "S 12° 00.00' - W 003° 05.25'");
});

test("FIX position input does not apply a conflicting native format pattern", () => {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    const pointPositionInput = html.match(/<input\b[^>]*id="pointPosition"[^>]*>/);

    assert.ok(pointPositionInput);
    assert.doesNotMatch(pointPositionInput[0], /\spattern=/);
    assert.match(
        pointPositionInput[0],
        /placeholder="N 54° 10\.12' - E 10° 12\.34'"/
    );
});

test("map point labels escape custom text and refresh coordinates after edits", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.elements.pointLabel.value = "<Waypoint>";
    app.elements.pointPosition.value = "N 10° 00.000' - E 020° 00.000'";
    app.submit("pointInfo");

    assert.match(app.markers[0].icon.html, /&lt;Waypoint&gt;/);
    assert.match(
        app.markers[0].icon.html,
        /N 10° 00\.0' E 020° 00\.0'/
    );
});

test("editing a DR leg recalculates its endpoint", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "60";
    app.submit("drForm");
    app.lines[0].fire("click");
    app.elements.lineBearing.value = "0";
    app.elements.lineDistance.value = "60";
    app.submit("lineInfo");

    assert.ok(Math.abs(app.markers[1].getLatLng().lat - 1) < 0.001);
    assert.ok(Math.abs(app.markers[1].getLatLng().lng) < 0.001);
    assert.match(app.markers[1].icon.html, /N 01° 00\.0' E 000° 00\.0'/);
});

test("clear removes navigation objects but preserves map layers", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "60";
    app.submit("drForm");
    app.select("clearTool");

    assert.match(app.confirmations[0], /delete all navigation points, routes/);
    assert.match(app.confirmations[0], /cannot be undone/i);
    assert.equal(app.layers.size, 3);
    assert.equal(app.markers.length, 2);
    assert.equal(app.lines.length, 1);
    assert.equal(app.text(), "Cleared");
    assert.equal(app.elements.drTool.disabled, true);

    app.select("fixTool");
    app.click(1, 1);
    assert.equal(app.markers.length, 3);
    assert.equal(app.markers[2].options.alt, "FIX 1");
});

test("cancelling clear preserves navigation objects and saved data", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(1, 2);
    const savedNavigation = app.storageValues.get("navi-tools.navigation.v1");
    app.setConfirmResult(false);

    app.select("clearTool");

    assert.equal(app.confirmations.length, 1);
    assert.match(app.confirmations[0], /cannot be undone/i);
    assert.equal(app.markers.length, 1);
    assert.equal(app.layers.has(app.markers[0]), true);
    assert.equal(app.storageValues.get("navi-tools.navigation.v1"), savedNavigation);
});

test("OpenSeaMap seamarks and the coordinate grid are enabled as overlays", () => {
    const app = createApp();
    assert.equal(app.layers.size, 3);
    assert.equal(app.layerControl.baseLayers.OpenStreetMap !== undefined, true);
    assert.equal(app.layerControl.overlays["Nautical Marks (OpenSeaMap)"] !== undefined, true);
    assert.equal(app.layerControl.overlays["Latitude/Longitude Grid"] !== undefined, true);
    assert.equal(
        app.layerControl.visibilityButton.parentNode,
        app.layerControl.list
    );
});

test("the coordinate grid renders canvas lines and coordinate labels", () => {
    const app = createApp();
    const tile = app.grid().createTile({ x: 0, y: 0, z: 6 });
    assert.equal(tile.tagName, "canvas");
    assert.equal(tile.width, 256);
    assert.equal(app.gridDrawOperations.filter(operation => operation === "stroke").length > 0, true);
    assert.equal(app.gridDrawOperations.filter(operation => operation === "label").length > 0, true);
    assert.equal(app.gridLabels.includes("E 000°"), true);
    assert.equal(app.gridLabels.includes("N 84°"), true);
    assert.equal(app.gridFont(), "9px Arial, sans-serif");
    assert.equal(
        app.gridBackgrounds.every(background =>
            background.fillStyle === "rgba(255, 255, 255, 0.78)"
        ),
        true
    );
    assert.equal(
        app.gridLabelPositions.every(label =>
            label.textAlign === "center" &&
            label.textBaseline === "middle" &&
            label.fillStyle === "rgba(18, 56, 70, 0.95)"
        ),
        true
    );
    assert.equal(
        app.gridLabelPositions.find(label => label.text === "E 000°").x,
        0
    );
    assert.equal(
        app.gridLabelPositions.find(label => label.text === "N 84°").y,
        256
    );
});

test("grid labels use padded degrees and precision appropriate to grid spacing", () => {
    const app = createApp();
    assert.equal(app.formatGridCoordinate(30, true), "N 30°");
    assert.equal(app.formatGridCoordinate(30.2, true), "N 30° 12'");
    assert.equal(app.formatGridCoordinate(-12.25, true), "S 12° 15'");
    assert.equal(app.formatGridCoordinate(10.2666666667, false), "E 010° 16'");
    assert.equal(app.formatGridCoordinate(-3.999999, false), "W 004°");
    assert.equal(app.formatGridCoordinate(30 + 12.1 / 60, true, 1), "N 30° 12.1'");
    assert.equal(app.formatGridCoordinate(30.2, true, 1), "N 30° 12'");
    assert.equal(app.formatGridCoordinate(30 + 12.12 / 60, true, 2), "N 30° 12.12'");
});

test("zoomed-in grid labels show fractional minutes where grid spacing requires it", () => {
    const app = createApp();
    app.setGridPixelBounds({
        min: { x: 10, y: 10 },
        max: { x: 246, y: 246 }
    });

    app.grid().createTile({ x: 0, y: 0, z: 15 });

    assert.equal(
        app.gridLabels.some(label => /^[EW] \d{3}° \d{2}\.\d+'$/.test(label)),
        true
    );
    assert.equal(
        app.gridLabels.some(label => /^[NS] \d{2}° \d{2}\.\d+'$/.test(label)),
        true
    );
});

test("grid labels only appear where grid lines meet the viewport border", () => {
    const app = createApp();
    app.setGridPixelBounds({
        min: { x: 0, y: 0 },
        max: { x: 3072, y: 768 }
    });

    app.grid().createTile({ x: 1, y: 1, z: 6 });
    assert.equal(app.gridLabelPositions.length, 0);

    app.grid().createTile({ x: 3, y: 0, z: 6 });
    assert.equal(app.gridLabelPositions.some(label => label.y === 8), true);

    app.grid().createTile({ x: 3, y: 2, z: 6 });
    assert.equal(app.gridLabelPositions.some(label => label.y === 248), true);

    app.grid().createTile({ x: 0, y: 1, z: 6 });
    assert.equal(app.gridLabelPositions.some(label => label.x === 20), true);

    app.grid().createTile({ x: 11, y: 1, z: 6 });
    assert.equal(app.gridLabelPositions.some(label => label.x === 236), true);
});

test("the coordinate grid refreshes its edge labels after movement and resize", () => {
    const app = createApp();
    app.grid().createTile({ x: 0, y: 0, z: 6 });
    const originalLabelCount = app.gridLabelPositions.length;
    const initialTopLabel = app.gridLabelPositions[0];

    app.setGridPixelBounds({
        min: { x: 20, y: 20 },
        max: { x: 300, y: 300 }
    });
    app.fireMapEvent("moveend");
    assert.equal(app.gridRedraws(), 1);
    app.grid().createTile({ x: 0, y: 0, z: 6 });
    assert.equal(app.gridLabelPositions.length > originalLabelCount, true);
    assert.notEqual(
        app.gridLabelPositions[originalLabelCount].y,
        initialTopLabel.y
    );

    app.setGridPixelBounds({
        min: { x: 20, y: 20 },
        max: { x: 300, y: 220 }
    });
    app.fireMapEvent("resize");
    assert.equal(app.gridRedraws(), 2);

    app.fireMapEvent("zoomend");
    assert.equal(app.gridRedraws(), 3);
});

test("the compass shows WMM2025 magnetic variation and annual change", async () => {
    const app = createApp();
    await app.ready();
    assert.equal(
        app.elements.magCompassTextTop.textContent,
        "VAR 5.0°E (" + new Date().getFullYear() + ")"
    );
    assert.equal(app.elements.magCompassTextBottom.textContent, "ANNUAL INCREASE 6'");
    assert.equal(app.elements.magCompassRose.style.transform, "rotate(5.0deg)");
});

test("dragging the compass recalculates variation at its new center location", async () => {
    const app = createApp();
    await app.ready();
    assert.deepEqual(app.magneticLocations[0], { lat: 54, lng: 10 });

    await app.dragCompass();

    assert.equal(app.compassStyle.left, "200px");
    assert.equal(app.compassStyle.top, "300px");
    assert.equal(app.mapDraggingDisabled(), false);
    assert.deepEqual(app.magneticLocations.at(-1), { lat: 56, lng: 11 });
});

test("resizing the compass updates its size and variation at the resized center", async () => {
    const app = createApp();
    await app.ready();
    assert.deepEqual(app.magneticLocations[0], { lat: 54, lng: 10 });

    await app.resizeCompass();

    assert.equal(app.compassStyle.width, "340px");
    assert.equal(app.compassStyle.height, "340px");
    assert.equal(app.mapDraggingDisabled(), false);
    assert.equal(app.compassClasses.has("resizing"), false);
    assert.deepEqual(app.magneticLocations.at(-1), { lat: 54.5, lng: 10.5 });
});

test("deleting a selected DR removes its defining line and confirms", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "60";
    app.submit("drForm");
    const annotation = app.annotations[0];
    app.deleteKey();

    assert.equal(app.confirmations.length, 1);
    assert.match(app.confirmations[0], /cannot be undone/i);
    assert.equal(app.layers.has(app.markers[0]), true);
    assert.equal(app.layers.has(app.markers[1]), false);
    assert.equal(app.layers.has(app.lines[0]), false);
    assert.equal(app.layers.has(annotation), false);
    assert.equal(app.text(), "Object and dependent DRs deleted");
});

test("deleting a FIX cascades through dependent DRs and lines", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "60";
    app.submit("drForm");
    app.select("drTool");
    app.elements.drBearing.value = "0";
    app.elements.drDistance.value = "60";
    app.submit("drForm");
    app.markers[0].fire("click");
    app.deleteKey();

    assert.match(app.confirmations[0], /dependent DR point/);
    assert.equal(app.layers.has(app.markers[0]), false);
    assert.equal(app.layers.has(app.markers[1]), false);
    assert.equal(app.layers.has(app.markers[2]), false);
    assert.equal(app.layers.has(app.lines[0]), false);
    assert.equal(app.layers.has(app.lines[1]), false);
});

test("cancelling deletion keeps the selected navigation graph", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.select("drTool");
    app.elements.drBearing.value = "90";
    app.elements.drDistance.value = "60";
    app.submit("drForm");
    app.setConfirmResult(false);
    app.deleteKey();

    assert.equal(app.layers.has(app.markers[0]), true);
    assert.equal(app.layers.has(app.markers[1]), true);
    assert.equal(app.layers.has(app.lines[0]), true);
});

test("Delete ignores editable controls and other keys", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(0, 0);
    app.deleteKey("Backspace");
    app.deleteKey("Delete", { tagName: "INPUT" });

    assert.equal(app.layers.has(app.markers[0]), true);
    assert.equal(app.confirmations.length, 0);
});

test("navigation points, branches, edits, and counters survive app reloads", () => {
    const firstSession = createApp();
    firstSession.select("fixTool");
    firstSession.click(10, 20);
    firstSession.elements.pointLabel.value = "Harbor";
    firstSession.elements.pointPosition.value =
        "N 10° 00.000' - E 020° 00.000'";
    firstSession.submit("pointInfo");

    firstSession.select("drTool");
    firstSession.elements.drBearing.value = "90";
    firstSession.elements.drDistance.value = "60";
    firstSession.submit("drForm");
    firstSession.select("drTool");
    firstSession.elements.drBearing.value = "0";
    firstSession.elements.drDistance.value = "60";
    firstSession.submit("drForm");
    firstSession.markers[0].fire("click");
    firstSession.select("drTool");
    firstSession.elements.drBearing.value = "180";
    firstSession.elements.drDistance.value = "10";
    firstSession.submit("drForm");

    firstSession.markers[0].dragTo({ lat: 11, lng: 21 });
    firstSession.endDrag(0);
    firstSession.lines[0].fire("click");
    firstSession.elements.lineBearing.value = "45";
    firstSession.elements.lineDistance.value = "12.5";
    firstSession.submit("lineInfo");

    const restored = createApp({ storageValues: firstSession.storageValues });
    assert.equal(restored.markers.length, 4);
    assert.equal(restored.lines.length, 3);
    assert.deepEqual(
        restored.markers.map(marker => marker.options.alt),
        ["Harbor", "DR 1", "DR 2", "DR 3"]
    );
    assert.equal(restored.markers[0].getLatLng().lat, 11);
    assert.equal(restored.markers[0].getLatLng().lng, 21);
    assert.equal(restored.lines[0].latlngs[0], restored.markers[0].getLatLng());
    assert.equal(restored.markers[1].getLatLng().lat, firstSession.markers[1].getLatLng().lat);

    restored.markers[0].fire("click");
    restored.select("drTool");
    restored.elements.drBearing.value = "0";
    restored.elements.drDistance.value = "1";
    restored.submit("drForm");
    assert.equal(restored.markers.at(-1).options.alt, "DR 4");

    restored.select("fixTool");
    restored.click(30, 40);
    assert.equal(restored.markers.at(-1).options.alt, "FIX 2");
});

test("clear removes saved navigation data as well as map objects", () => {
    const app = createApp();
    app.select("fixTool");
    app.click(1, 2);
    assert.equal(app.storageValues.size, 1);

    app.select("clearTool");

    assert.equal(app.storageValues.size, 0);
    const reloaded = createApp({ storageValues: app.storageValues });
    assert.equal(reloaded.markers.length, 0);
    assert.equal(reloaded.lines.length, 0);
});

test("map viewport is saved after movement and restored on reload", () => {
    const app = createApp();
    assert.deepEqual(app.viewport(), {
        center: { lat: 54, lng: 10 },
        zoom: 6
    });

    app.setViewport(37.5, -122.25, 9);
    assert.deepEqual(
        JSON.parse(app.storageValues.get("navi-tools.viewport.v1")),
        { lat: 37.5, lng: -122.25, zoom: 9 }
    );

    const restored = createApp({ storageValues: app.storageValues });
    assert.deepEqual(restored.viewport(), {
        center: { lat: 37.5, lng: -122.25 },
        zoom: 9
    });
});

test("storage read, write, and invalid-data failures are shown to the user", () => {
    const readFailure = createApp({ failStorageRead: true });
    assert.match(readFailure.text(), /Navigation data load map viewport failed/);

    const writeFailure = createApp({ failStorageWrite: true });
    writeFailure.select("fixTool");
    writeFailure.click(1, 2);
    assert.match(writeFailure.text(), /Navigation data save failed/);
    writeFailure.setViewport(40, -70, 8);
    assert.match(writeFailure.text(), /Navigation data save map viewport failed/);

    const failedGcrSave = createApp({ failStorageWrite: true });
    failedGcrSave.select("fixTool");
    failedGcrSave.click(1, 2);
    failedGcrSave.select("gcrTool");
    failedGcrSave.click(3, 4);
    assert.match(failedGcrSave.text(), /Navigation data save failed/);

    const failedBearingSave = createApp({ failStorageWrite: true });
    failedBearingSave.select("fixTool");
    failedBearingSave.click(1, 2);
    failedBearingSave.select("brgToTool");
    failedBearingSave.elements.brgToBearing.value = "90";
    failedBearingSave.submit("brgToForm");
    assert.match(failedBearingSave.text(), /Navigation data save failed/);

    const failedInterceptSave = createApp({ failStorageWrite: true });
    failedInterceptSave.select("fixTool");
    failedInterceptSave.click(1, 2);
    failedInterceptSave.select("intTool");
    failedInterceptSave.elements.intName.value = "Sirius";
    failedInterceptSave.elements.intBearing.value = "90";
    failedInterceptSave.elements.intDistance.value = "2";
    failedInterceptSave.submit("intForm");
    assert.match(failedInterceptSave.text(), /Navigation data save failed/);

    const storageValues = new Map([
        ["navi-tools.navigation.v1", "{not valid JSON"]
    ]);
    const invalidState = createApp({ storageValues });
    assert.equal(invalidState.markers.length, 0);
    assert.match(invalidState.text(), /Navigation data load failed/);
    assert.equal(storageValues.get("navi-tools.navigation.v1"), "{not valid JSON");

    const invalidViewportValues = new Map([
        ["navi-tools.viewport.v1", JSON.stringify({ lat: 100, lng: 0, zoom: 7 })]
    ]);
    const invalidViewport = createApp({ storageValues: invalidViewportValues });
    assert.deepEqual(invalidViewport.viewport(), {
        center: { lat: 54, lng: 10 },
        zoom: 6
    });
    assert.match(invalidViewport.text(), /load map viewport failed/);
    assert.equal(
        invalidViewportValues.get("navi-tools.viewport.v1"),
        JSON.stringify({ lat: 100, lng: 0, zoom: 7 })
    );
});
