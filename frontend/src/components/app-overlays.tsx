import { CommandModal, type ModalSpec } from "./command-modal";
import { CommandPalette } from "./command-palette";
import { ImagePreviewModal } from "./file-uploader";
import { InboxDrawer } from "./inbox-drawer";
import { PasswordModal } from "./password-modal";
import { RequestDrawer } from "./request-drawer";
import { apiRequest } from "../lib/api-client";
import { getHandoff } from "../lib/workflow-rules";
import type { AppStateData, AttachmentItem, PageKey, RequestRecord } from "../types/demand";

export function AppOverlays({
  data,
  page,
  selectedProject,
  activeRecord,
  detailTab,
  modal,
  searchOpen,
  inboxOpen,
  passwordOpen,
  forcedPassword,
  previewFile,
  desktopNotify,
  readMap,
  onCloseDetail,
  onOpenDetail,
  onSetModal,
  onCloseSearch,
  onCloseInbox,
  onClosePassword,
  onOpenPreview,
  onClosePreview,
  onNavigate,
  onDirectExecute,
  onCopyLink,
  onToggleDesktopNotify,
  onMarkRead,
  onMarkAllRead,
  onLogout,
  onUnauthorized,
  onRefreshState,
  onToast,
  buildBackHash,
}: {
  data: AppStateData;
  page: PageKey;
  selectedProject: string;
  activeRecord: RequestRecord | null;
  detailTab?: string;
  modal: ModalSpec;
  searchOpen: boolean;
  inboxOpen: boolean;
  passwordOpen: boolean;
  forcedPassword: boolean;
  previewFile: AttachmentItem | null;
  desktopNotify: boolean;
  readMap: Record<string, string>;
  onCloseDetail: () => void;
  onOpenDetail: (id: string, tab?: string) => void;
  onSetModal: (m: ModalSpec) => void;
  onCloseSearch: () => void;
  onCloseInbox: () => void;
  onClosePassword: () => void;
  onOpenPreview: (f: AttachmentItem) => void;
  onClosePreview: () => void;
  onNavigate: (p: PageKey) => void;
  onDirectExecute: (id: string, cmd: string, item?: number) => Promise<void>;
  onCopyLink: (id: string) => void;
  onToggleDesktopNotify: () => void;
  onMarkRead: (rid: string, updated: string) => void;
  onMarkAllRead: () => void;
  onLogout: () => void;
  onUnauthorized: () => void;
  onRefreshState: () => Promise<AppStateData>;
  onToast: (msg: string) => void;
  buildBackHash: () => string;
}) {
  return (
    <>
      <RequestDrawer
        request={activeRecord}
        data={data}
        initialTab={detailTab}
        onClose={() => {
          onCloseDetail();
          history.replaceState(null, "", buildBackHash());
        }}
        onOpenCommand={(id, cmd, item) => onSetModal({ type: "command", id, cmd, item })}
        onDirectExecute={onDirectExecute}
        onSubmitComment={async (rid, text, files) => {
          await apiRequest(
            `requests/${rid}/comments`,
            { text, files: files.map((f) => ({ name: f.name, content: f.content })) },
            onUnauthorized,
          );
          await onRefreshState();
          onToast("讨论已发送");
        }}
        onPreviewImage={onOpenPreview}
        onCopyLink={onCopyLink}
        onSelectRequest={(id) => onOpenDetail(id)}
      />

      <CommandModal
        spec={modal}
        data={data}
        selectedProject={selectedProject}
        onClose={() => onSetModal(null)}
        onSwitchCommand={(id, cmd) => onSetModal({ type: "command", id, cmd })}
        onInspectLatest={(id) => {
          onSetModal(null);
          onOpenDetail(id);
        }}
        onSubmitNew={async (payload) => {
          const res = await apiRequest<{ id: string }>("requests", payload, onUnauthorized);
          const fresh = await onRefreshState();
          onSetModal(null);
          onOpenDetail(res.id);
          const created = fresh.requests.find((x) => x.id === res.id);
          const turn = created ? getHandoff(created, fresh.users, fresh.projects) : null;
          onToast(`已提交 ${res.id}${turn ? ` · ${turn.actor} ${turn.instruction}` : ""}`);
        }}
        onSubmitCommand={async (id, payload) => {
          await apiRequest<{ id: string }>("requests/" + id, payload, onUnauthorized);
          const fresh = await onRefreshState();
          onSetModal(null);
          const updated = fresh.requests.find((x) => x.id === id);
          const turn = updated ? getHandoff(updated, fresh.users, fresh.projects) : null;
          onToast(`已保存${turn ? ` · ${turn.actor}: ${turn.instruction}` : ""}`);
        }}
        onSubmitBaseline={async (payload) => {
          await apiRequest<{ id: string }>("baselines", payload, onUnauthorized);
          await onRefreshState();
          onSetModal(null);
          onNavigate("baselines");
          onToast("已保存本期范围基线");
        }}
      />

      <CommandPalette
        open={searchOpen}
        data={data}
        onClose={onCloseSearch}
        onSelectRequest={(id) => onOpenDetail(id)}
        onNavigate={onNavigate}
      />

      <InboxDrawer
        open={inboxOpen}
        data={data}
        desktopEnabled={desktopNotify}
        readMap={readMap}
        onToggleDesktop={onToggleDesktopNotify}
        onMarkRead={onMarkRead}
        onMarkAllRead={onMarkAllRead}
        onClose={onCloseInbox}
        onSelectRequest={onOpenDetail}
      />

      <PasswordModal
        open={passwordOpen || forcedPassword}
        forced={forcedPassword}
        onClose={onClosePassword}
        onLogout={onLogout}
        onSuccess={async () => {
          await onRefreshState();
          onToast("密码修改成功");
        }}
      />

      <ImagePreviewModal file={previewFile} onClose={onClosePreview} />
      <span className="hidden" data-page={page} />
    </>
  );
}
