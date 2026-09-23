import type React from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { Button } from "@/components/Button";
import { Text } from "@/components/common/Text";
import { useScaledTVTypography } from "@/constants/TVTypography";
import useRouter from "@/hooks/useAppRouter";
import { usePangolinPairing } from "@/hooks/usePangolinPairing";
import { scaleSize } from "@/utils/scaleSize";

/** TV pairing: QR plus code for manual entry, approved from the user's phone. */
export const TVPangolinPairing: React.FC = () => {
  const { t } = useTranslation();
  const typography = useScaledTVTypography();
  const router = useRouter();
  const { status, code, approveUrl, restart } = usePangolinPairing(() =>
    router.back(),
  );

  return (
    <View
      className='flex-1 flex-row items-center justify-center bg-black'
      style={{ padding: scaleSize(60), gap: scaleSize(48) }}
    >
      {status === "waiting" && code ? (
        <View
          className='bg-white rounded-2xl'
          style={{ padding: scaleSize(16) }}
        >
          <QRCode value={approveUrl} size={scaleSize(280)} />
        </View>
      ) : (
        <ActivityIndicator size='large' color='white' />
      )}

      <View style={{ maxWidth: scaleSize(560), gap: scaleSize(16) }}>
        <Text style={{ fontSize: typography.title }} className='font-bold'>
          {t("pangolin.title")}
        </Text>
        <Text
          style={{ fontSize: typography.body }}
          className='text-neutral-400'
        >
          {t("pangolin.tv_instructions")}
        </Text>

        {status === "waiting" && code && (
          <>
            <Text
              style={{
                fontSize: typography.title,
                letterSpacing: scaleSize(6),
              }}
              className='text-white font-bold'
            >
              {code}
            </Text>
            <Text
              style={{ fontSize: typography.callout }}
              className='text-neutral-500'
            >
              {approveUrl}
            </Text>
          </>
        )}

        {status === "establishing" && (
          <Text
            style={{ fontSize: typography.body }}
            className='text-neutral-400'
          >
            {t("pangolin.establishing")}
          </Text>
        )}

        {status === "expired" && (
          <>
            <Text
              style={{ fontSize: typography.body }}
              className='text-neutral-400'
            >
              {t("pangolin.code_expired")}
            </Text>
            <Button hasTVPreferredFocus onPress={restart}>
              {t("pangolin.get_new_code")}
            </Button>
          </>
        )}

        {status === "error" && (
          <>
            <Text
              style={{ fontSize: typography.body }}
              className='text-red-500'
            >
              {t("pangolin.error")}
            </Text>
            <Button hasTVPreferredFocus onPress={restart}>
              {t("pangolin.try_again")}
            </Button>
          </>
        )}
      </View>
    </View>
  );
};
