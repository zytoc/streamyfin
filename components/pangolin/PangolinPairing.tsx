import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";
import { toast } from "sonner-native";
import { Button } from "@/components/Button";
import { Text } from "@/components/common/Text";
import { Loader } from "@/components/Loader";
import { usePangolinPairing } from "@/hooks/usePangolinPairing";
import { useSafeAreaInsets } from "@/hooks/useSafeAreaInsets";

// TV has no browser, and loads this file too.
const WebBrowser = !Platform.isTV ? require("expo-web-browser") : null;

/** The phone's pairing screen: the user approves in the browser. */
export const PangolinPairing: React.FC = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { status, code, url, restart, close } = usePangolinPairing();

  const openBrowser = () =>
    WebBrowser.openBrowserAsync(url).catch(() =>
      toast.error(t("custom_links.could_not_open_link")),
    );

  return (
    <View
      className='flex-1 justify-center px-6'
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
    >
      <Text className='text-2xl font-bold mb-2'>{t("pangolin.title")}</Text>

      {status === "loading" && <Loader />}

      {status === "waiting" && (
        <>
          <Text className='text-neutral-400 mb-6'>
            {t("pangolin.phone_instructions")}
          </Text>
          <Text className='text-4xl font-bold text-center tracking-widest mb-6'>
            {code}
          </Text>
          <Button onPress={openBrowser}>{t("pangolin.open_browser")}</Button>
        </>
      )}

      {status === "expired" && (
        <>
          <Text className='text-neutral-400 mb-6'>
            {t("pairing.code_expired")}
          </Text>
          <Button onPress={restart}>{t("pairing.get_new_code")}</Button>
        </>
      )}

      {(status === "refused" || status === "error") && (
        <>
          <Text className='text-neutral-400 mb-6'>
            {t(status === "refused" ? "pangolin.refused" : "pangolin.failed")}
          </Text>
          <Button onPress={restart}>{t("pangolin.try_again")}</Button>
        </>
      )}

      <Button className='mt-3' color='black' onPress={close}>
        {t("common.cancel")}
      </Button>
    </View>
  );
};
