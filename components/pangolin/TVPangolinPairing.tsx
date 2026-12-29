import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { Text } from "@/components/common/Text";
import { TVButton } from "@/components/tv/TVButton";
import { useScaledTVTypography } from "@/constants/TVTypography";
import { usePangolinPairing } from "@/hooks/usePangolinPairing";
import { useTVBackPress } from "@/hooks/useTVBackPress";
import { scaleSize } from "@/utils/scaleSize";

/** The TV's pairing screen: the user approves on a phone. */
export const TVPangolinPairing: React.FC = () => {
  const { t } = useTranslation();
  const typography = useScaledTVTypography();
  const { status, code, url, address, restart, close } = usePangolinPairing();

  useTVBackPress(() => {
    close();
    return true;
  }, [close]);

  const message = {
    loading: t("common.loading"),
    waiting: t("pangolin.tv_instructions"),
    expired: t("pairing.code_expired"),
    refused: t("pangolin.refused"),
    error: t("pangolin.failed"),
  }[status];
  const waiting = status === "waiting";
  const busy = waiting || status === "loading";

  return (
    <View
      className='flex-1 flex-row items-center justify-center bg-black'
      style={{ padding: scaleSize(60), gap: scaleSize(48) }}
    >
      {waiting && (
        <View
          className='bg-white rounded-2xl'
          style={{ padding: scaleSize(16) }}
        >
          <QRCode value={url} size={scaleSize(280)} />
        </View>
      )}

      <View style={{ maxWidth: scaleSize(640), gap: scaleSize(16) }}>
        <Text style={{ fontSize: typography.title }} className='font-bold'>
          {t("pangolin.title")}
        </Text>
        <Text
          style={{ fontSize: typography.body }}
          className='text-neutral-400'
        >
          {message}
        </Text>

        {status === "loading" && (
          <ActivityIndicator size='large' color='white' />
        )}

        {waiting && (
          <>
            <Text
              style={{
                fontSize: typography.title,
                letterSpacing: scaleSize(6),
              }}
              className='font-bold'
            >
              {code}
            </Text>
            <Text
              style={{ fontSize: typography.callout }}
              className='text-neutral-400'
            >
              {address}
            </Text>
          </>
        )}

        <TVButton
          key={busy ? "cancel" : "restart"}
          hasTVPreferredFocus
          onPress={busy ? close : restart}
        >
          <Text style={{ fontSize: typography.callout, color: "#000000" }}>
            {busy
              ? t("common.cancel")
              : t(
                  status === "expired"
                    ? "pairing.get_new_code"
                    : "pangolin.try_again",
                )}
          </Text>
        </TVButton>
      </View>
    </View>
  );
};
