import { useRef } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { MaterialIcons } from '@expo/vector-icons';
import { C, s, F } from '../theme';
import { Btn } from '../ui';

const TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'];

/** Full-screen camera that reads one barcode and hands it back with onScanned(code). */
export default function BarcodeScanner({ visible, onScanned, onClose }) {
  const [permission, requestPermission] = useCameraPermissions();
  const done = useRef(false);
  if (!visible) { done.current = false; return null; }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {permission?.granted ? (
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: TYPES }}
            onBarcodeScanned={({ data }) => {
              if (done.current || !data) return;
              done.current = true;
              onScanned(data);
            }}
          />
        ) : (
          <View style={[s.pad, { flex: 1, justifyContent: 'center', backgroundColor: C.bg }]}>
            <Text style={[s.h2, { textAlign: 'center' }]}>Camera needed</Text>
            <Text style={[s.muted, { textAlign: 'center', marginBottom: 16 }]}>Allow the camera to scan product barcodes while billing.</Text>
            {permission === null || permission.canAskAgain
              ? <Btn title="Allow camera" icon="photo-camera" onPress={requestPermission} />
              : <Text style={[s.muted, { textAlign: 'center' }]}>Camera permission is off. Turn it on for Bonitaa ERP in the phone settings.</Text>}
          </View>
        )}
        {permission?.granted && (
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 270, height: 170, borderWidth: 3, borderColor: C.gold, borderRadius: 16 }} />
            <Text style={{ color: '#fff', marginTop: 16, fontSize: 15, fontFamily: F.regular }}>Hold the barcode inside the frame</Text>
          </View>
        )}
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close scanner"
          style={{ position: 'absolute', top: 40, right: 16, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 24, padding: 10 }}>
          <MaterialIcons name="close" size={26} color="#fff" />
        </Pressable>
      </View>
    </Modal>
  );
}
