import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ModalOverlay } from "../components/ModalOverlay";
import { NodeDetailPanel, type NodeView } from "./nodes/NodeDetailPanel";
import { PacketAnalyzerDrawer } from "./packets/PacketAnalyzerDrawer";
import { usePacketDetail } from "./packets/usePacketDetail";
import { PacketPathMapModal } from "./map/PacketPathMapModal";
import type { PacketDetail } from "../types/api";

export type InvestigationTarget =
  | { kind: "node"; id: string; view?: NodeView }
  | { kind: "packet"; hash: string; observationId?: number }
  | { kind: "path"; detail: PacketDetail; selectedKey?: string };

export interface Investigation {
  key: string;
  target: InvestigationTarget;
}

// Each panel stays mounted underneath the next one so its selection, scroll and trigger survive.
export function InvestigationPanel({ target, inactive, onClose, onOpen, onViewObserver, onOpenObserverDashboard, onViewOnMap }: {
  target: InvestigationTarget; inactive: boolean; onClose: () => void;
  onOpen: (target: InvestigationTarget) => void; onViewObserver: (id: string, packet?: { hash: string; observationId?: number }, view?: NodeView) => void;
  onOpenObserverDashboard?: (id: string) => void;
  onViewOnMap?: (nodeId: string, lat: number, lng: number) => void;
}) {
  const { t } = useTranslation();
  const { data: detail, isLoading } = usePacketDetail(target.kind === "packet" ? target.hash : null);
  const [selected, setSelected] = useState<number | null>(target.kind === "packet" ? target.observationId ?? null : null);
  const node = (id: string) => onOpen({ kind: "node", id });
  const packet = (hash: string, observationId?: number) => onOpen({ kind: "packet", hash, observationId });
  if (target.kind === "path") return <PacketPathMapModal detail={target.detail} initialSelectedKey={target.selectedKey} inactive={inactive} onClose={onClose} />;
  return <ModalOverlay label={t(target.kind === "node" ? "investigation.nodeDialog" : "investigation.packetDialog")} inactive={inactive} onClose={onClose}>
    {target.kind === "node" ? (
      <NodeDetailPanel nodeId={target.id} view={target.view} onClose={onClose} onViewObserver={(id, view) => onViewObserver(id, undefined, view)} onOpenObserverDashboard={onOpenObserverDashboard} onViewNode={node} onAnalyzePacket={packet} onViewOnMap={onViewOnMap && ((lat, lng) => onViewOnMap(target.id, lat, lng))} />
    ) : (
      <PacketAnalyzerDrawer
        detail={detail} loading={isLoading} selectedObservationId={selected} onSelectObservation={setSelected}
        requireSelectedObservation={target.observationId !== undefined} syncUrl={false}
        onClose={onClose} onViewObserver={(id, observationId) => onViewObserver(id, { hash: target.hash, observationId: observationId ?? selected ?? undefined })} onViewNode={node}
        onViewPath={key => { if (detail) onOpen({ kind: "path", detail, selectedKey: key }); }}
      />
    )}
  </ModalOverlay>;
}
