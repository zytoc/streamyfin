import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { toast } from "sonner-native";
import { Button } from "@/components/Button";
import { Input } from "@/components/common/Input";
import { Text } from "@/components/common/Text";
import { ListGroup } from "@/components/list/ListGroup";
import { storage } from "@/utils/mmkv";
import { approveDeviceCode } from "@/utils/pangolin";
import { getPangolinSession } from "@/utils/pangolin/store";

/** Approve a code shown on another device, using this device's stored session. */
export const PangolinApproveDevice: React.FC = () => {
  const { t } = useTranslation();
  const serverUrl = storage.getString("serverUrl") ?? "";
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    getPangolinSession(serverUrl).then((s) => setHasSession(!!s));
  }, [serverUrl]);

  const approve = async () => {
    const session = await getPangolinSession(serverUrl);
    if (!session) {
      toast.error(t("pangolin.no_session"));
      return;
    }
    setBusy(true);
    try {
      await approveDeviceCode(session.endpoint, session.userToken, code);
      toast.success(t("pangolin.device_approved"));
      setCode("");
    } catch {
      toast.error(t("pangolin.approval_failed"));
    } finally {
      setBusy(false);
    }
  };

  if (!hasSession) return null;

  return (
    <ListGroup title={t("pangolin.approve_device")}>
      <View className='p-4 flex flex-col gap-4'>
        <Text className='text-neutral-400'>
          {t("pangolin.approve_device_hint")}
        </Text>
        <Input
          placeholder='XXXX-XXXX'
          value={code}
          onChangeText={(v) => setCode(v.toUpperCase())}
          autoCapitalize='characters'
          autoCorrect={false}
        />
        <Button loading={busy} disabled={code.length < 8} onPress={approve}>
          {t("pangolin.approve")}
        </Button>
      </View>
    </ListGroup>
  );
};
