import { useEffect, useState } from "react";
import { useZxing } from "react-zxing";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";

const SUPPORTED_FORMATS = [
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.ITF,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.CODABAR,
    BarcodeFormat.QR_CODE,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.PDF_417
];

/**
 * Shared Barcode Scanner Component
 * Reusable across admin and user interfaces
 */
export function Scanner({ onScan, onClose, label = "Apuntando a Código de Barras" }) {
    const [cameraError, setCameraError] = useState("");
    const [zoom, setZoom] = useState(1);
    const [maxZoom, setMaxZoom] = useState(1);
    const [hasZoom, setHasZoom] = useState(false);

    const { ref } = useZxing({
        onResult(result) {
            const text = result.getText()?.trim();
            if (text) {
                onScan(text);
            }
        },
        onError(error) {
            if (error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError") {
                setCameraError("Permiso de cámara denegado. Habilita el acceso a la cámara en tu navegador.");
            } else if (error?.name === "NotFoundError" || error?.name === "DevicesNotFoundError") {
                setCameraError("No se encontró una cámara disponible en este dispositivo.");
            } else if (error?.name === "NotReadableError") {
                setCameraError("La cámara está siendo usada por otra aplicación.");
            }
        },
        options: {
            hints: new Map([
                [DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_FORMATS],
                [DecodeHintType.TRY_HARDER, true]
            ])
        },
        constraints: {
            video: {
                facingMode: { ideal: "environment" },
                width: { ideal: 1920 },
                height: { ideal: 1080 },
                focusMode: "continuous"
            }
        }
    });

    useEffect(() => {
        const video = ref.current;
        if (!video) return;

        const handleStream = () => {
            if (!video.srcObject) return;
            const track = video.srcObject.getVideoTracks()[0];
            if (!track || typeof track.getCapabilities !== "function") return;

            const capabilities = track.getCapabilities();
            if (capabilities?.zoom) {
                setHasZoom(true);
                setMaxZoom(capabilities.zoom.max);
                setZoom(capabilities.zoom.min || 1);
            }
        };

        video.addEventListener("loadedmetadata", handleStream);
        return () => video.removeEventListener("loadedmetadata", handleStream);
    }, [ref]);

    const handleZoomChange = async (e) => {
        const newZoom = Number(e.target.value);
        setZoom(newZoom);

        const video = ref.current;
        if (video && video.srcObject) {
            const track = video.srcObject.getVideoTracks()[0];
            if (track) {
                try {
                    await track.applyConstraints({ advanced: [{ zoom: newZoom }] });
                } catch (err) {
                    console.error("Zoom failed", err);
                }
            }
        }
    };

    return (
        <div style={{ marginBottom: "1rem", background: "#000", borderRadius: "8px", overflow: "hidden", position: "relative", minHeight: "220px" }}>
            <video ref={ref} style={{ width: "100%", display: "block", maxHeight: "280px", objectFit: "cover" }} />

            {!cameraError && (
                <div
                    style={{
                        position: "absolute",
                        top: "50%",
                        left: "50%",
                        transform: "translate(-50%, -50%)",
                        width: "80%",
                        height: "110px",
                        border: "2px solid rgba(16, 185, 129, 0.85)",
                        boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.45)",
                        borderRadius: "8px",
                        pointerEvents: "none"
                    }}
                />
            )}

            {cameraError && (
                <div
                    style={{
                        position: "absolute",
                        inset: 0,
                        background: "rgba(15, 23, 42, 0.92)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: "1.25rem",
                        textAlign: "center",
                        color: "#fca5a5",
                        fontSize: "0.85rem"
                    }}
                >
                    {cameraError}
                </div>
            )}

            {hasZoom && !cameraError && (
                <div style={{ position: "absolute", bottom: "42px", left: "10%", width: "80%", zIndex: 10 }}>
                    <label style={{ color: "white", display: "flex", alignItems: "center", gap: "8px", background: "rgba(0,0,0,0.55)", padding: "4px 10px", borderRadius: "20px", fontSize: "0.75rem" }}>
                        <span>🔍</span>
                        <input
                            type="range"
                            min="1"
                            max={maxZoom}
                            step="0.1"
                            value={zoom}
                            onChange={handleZoomChange}
                            style={{ flex: 1 }}
                        />
                        <span>{Math.round(maxZoom)}x</span>
                    </label>
                </div>
            )}

            <button
                type="button"
                onClick={onClose}
                style={{
                    position: "absolute",
                    top: "10px",
                    right: "10px",
                    background: "#ef4444",
                    color: "white",
                    border: "none",
                    padding: "0.35rem 0.65rem",
                    borderRadius: "4px",
                    cursor: "pointer",
                    fontSize: "0.75rem",
                    fontWeight: "600",
                    zIndex: 15
                }}
            >
                Cerrar
            </button>

            <p style={{ color: "white", textAlign: "center", padding: "0.4rem", margin: 0, position: "absolute", bottom: 0, width: "100%", background: "rgba(0,0,0,0.6)", fontSize: "0.75rem" }}>
                {label}
            </p>
        </div>
    );
}
