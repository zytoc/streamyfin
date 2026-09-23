import * as WebBrowser from "expo-web-browser";
import type React from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { Text } from "@/components/common/Text";
import useRouter from "@/hooks/useAppRouter";
import { usePangolinPairing } from "@/hooks/usePangolinPairing";

/** Mobile pairing: approve in the browser on this device, polling picks it up. */
export const PangolinPairing: React.FC = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { status, code, approveUrl, restart } = usePangolinPairing(() =>
    router.back(),
  );

  return (
    <View
      className='flex-1 justify-center px-6'
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
    >
      <Text className='text-2xl font-bold mb-2'>{t("pangolin.title")}</Text>
      <Text className='text-neutral-400 mb-6'>{t("pangolin.description")}</Text>

      {status === "starting" && <ActivityIndicator />}

      {status === "waiting" && code && (
        <>
          <Text className='text-4xl font-bold text-center tracking-widest mb-6'>
            {code}
          </Text>
          {/* In-app tab: a link intent gets grabbed by the Pangolin app, which can't approve */}
          <Button onPress={() => WebBrowser.openBrowserAsync(approveUrl)}>
            {t("pangolin.open_approval_page")}
          </Button>
          <Text className='text-neutral-500 text-center mt-4'>
            {t("pangolin.waiting_for_approval")}
          </Text>
        </>
      )}

      {status === "establishing" && (
        <>
          <ActivityIndicator />
          <Text className='text-neutral-400 text-center mt-4'>
            {t("pangolin.establishing")}
          </Text>
        </>
      )}

      {status === "expired" && (
        <>
          <Text className='text-neutral-400 text-center mb-4'>
            {t("pangolin.code_expired")}
          </Text>
          <Button onPress={restart}>{t("pangolin.get_new_code")}</Button>
        </>
      )}

      {status === "error" && (
        <>
          <Text className='text-red-500 text-center mb-4'>
            {t("pangolin.error")}
          </Text>
          <Button onPress={restart}>{t("pangolin.try_again")}</Button>
        </>
      )}
    </View>
  );
};
