// @ts-check

import { mountVis } from "./_mount.js";
import { area as mountArea } from "./area.js";
import { buildBinsSvg, hitTestBins, bar as mountBar, paintBinsCanvas } from "./bar.js";
import { buildCandleSvg, candle as mountCandle, paintCandleCanvas } from "./candle.js";
import { cursor } from "./cursor.js";
import { assertGeoProjection, hitTestGeo, renderGeoCanvas } from "./geo.js";
import {
  budget,
  FRAME_TAG,
  OPEN_TAG,
  QUOTA_TAG,
  telemetry,
  inspect as visInspect,
  stream as visStream,
} from "./gov.js";
import { line as mountLine } from "./line.js";
import { buildPartSvg, hitTestPart, paintPartCanvas } from "./part.js";
import { spark as mountSpark } from "./spark.js";
import { infer } from "./store.js";

export { FRAME_TAG, infer, OPEN_TAG, QUOTA_TAG };

const FULL_DRIVER = {
  candleSvg: buildCandleSvg,
  candleCanvas: paintCandleCanvas,
  binsSvg: buildBinsSvg,
  binsCanvas: paintBinsCanvas,
  binsHit: hitTestBins,
  partSvg: buildPartSvg,
  partCanvas: paintPartCanvas,
  partHit: hitTestPart,
  geoAssert: assertGeoProjection,
  geoRender: renderGeoCanvas,
  geoHit: hitTestGeo,
};

export const vis = Object.assign(
  (/** @type {any} */ input, /** @type {import("./gov.js").VisOptions} */ opts) =>
    mountVis("auto", input, opts, FULL_DRIVER),
  {
    infer,
    budget,
    inspect: visInspect,
    stream: visStream,
    telemetry,
    cursor,
    FRAME_TAG,
    QUOTA_TAG,
    OPEN_TAG,
    bins: mountBar,
    bar: mountBar,
    pie: (/** @type {any} */ s, /** @type {import("./gov.js").VisOptions} */ o) =>
      mountVis("pie", s, o, FULL_DRIVER),
    line: mountLine,
    spark: mountSpark,
    scatter: (/** @type {any} */ s, /** @type {import("./gov.js").VisOptions} */ o) =>
      mountVis("scatter", s, o),
    area: mountArea,
    spans: (/** @type {any} */ s, /** @type {import("./gov.js").VisOptions} */ o) =>
      mountVis("spans", s, o, FULL_DRIVER),
    candle: mountCandle,
    grid: (/** @type {any} */ s, /** @type {import("./gov.js").VisOptions} */ o) =>
      mountVis("grid", s, o, FULL_DRIVER),
    geo: (/** @type {any} */ s, /** @type {import("./gov.js").VisOptions} */ o) => {
      assertGeoProjection(o?.projection);
      return mountVis("geo", s, o, FULL_DRIVER);
    },
  },
);
