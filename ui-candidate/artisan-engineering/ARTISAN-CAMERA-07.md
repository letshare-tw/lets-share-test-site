# ARTISAN-CAMERA-07 / PHOTO-LAB-05
2026-11-22 — test ui-candidate only

Artisan capture remains portrait 3:4. Explicit preferred camera aspect ratio 0.75 and centered object-fit cover match existing centered 3:4 canvas crop. SVG overlays use lightly darkened exterior (18%), transparent clothing interior (3% white), and thin dashed white shirt silhouette. Pointer events disabled. Front/back retain guide; defect mode keeps existing hidden-guide close-up behavior. Only video pixels are drawn into saved JPEG; overlay and labels never enter canvas.

Photo lab product capture rectangular guide replaced with shirt-shaped transparent SVG. Calibration stage hides garment guide. Product silhouette stays within existing hanging segmentation ROI (32%-95% image height); processing and stored calibration unchanged. Portrait preview/capture unchanged. This does not integrate lab processing into artisan inventory or enable new database writes. No shadow/background changes in this patch.

Validation: syntax checks, live-head source comparison, crop geometry checks for portrait/landscape/4:3/16:9 streams, markup/overlay capture-source checks. Phone hardware camera framing and permissions require user acceptance.
