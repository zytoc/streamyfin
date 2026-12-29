import { Platform } from "react-native";
import { PangolinPairing } from "@/components/pangolin/PangolinPairing";
import { TVPangolinPairing } from "@/components/pangolin/TVPangolinPairing";

const PangolinPairingPage: React.FC = () => {
  if (Platform.isTV) {
    return <TVPangolinPairing />;
  }

  return <PangolinPairing />;
};

export default PangolinPairingPage;
