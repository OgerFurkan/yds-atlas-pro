import { useTranslation } from "react-i18next";
import { ToastContainer } from "react-toastify";
import { AtlasToastClose, AtlasToastIcon } from "@/app/components/atlas-toast-controls";

export function WorkspaceToasts() {
  const { t } = useTranslation();
  return (
    <ToastContainer
      position="top-right"
      autoClose={3500}
      limit={3}
      newestOnTop
      closeOnClick={false}
      pauseOnFocusLoss
      aria-label={t("common.notifications")}
      toastClassName="atlas-toast"
      icon={AtlasToastIcon}
      closeButton={AtlasToastClose}
    />
  );
}
