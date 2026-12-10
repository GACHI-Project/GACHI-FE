import { Ionicons } from '@expo/vector-icons';
import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import colors from '../../constants/colors';
import styles from '../../styles/scan/loading';

interface PdfScanPreviewProps {
  fileUri: string;
  accessibilityLabel: string;
}

const pdfPreview = requireOptionalNativeModule<{
  renderFirstPage: (fileUri: string) => Promise<string | null>;
}>('GachiPdfPreview');

const PdfScanPreview = ({ fileUri, accessibilityLabel }: PdfScanPreviewProps) => {
  const [imageUri, setImageUri] = useState<string | null>(null);

  useEffect(() => {
    if (!pdfPreview) return undefined;

    let active = true;
    void pdfPreview.renderFirstPage(fileUri).then(
      (renderedUri) => {
        if (active) setImageUri(renderedUri);
      },
      () => {
        if (active) setImageUri(null);
      }
    );
    return () => {
      active = false;
    };
  }, [fileUri]);

  if (imageUri) {
    return (
      <Image
        source={{ uri: imageUri }}
        style={styles.image}
        resizeMode="contain"
        accessibilityLabel={accessibilityLabel}
        onError={() => setImageUri(null)}
      />
    );
  }

  return (
    <View style={[styles.imagePlaceholder, styles.pdfPlaceholder]}>
      <Ionicons name="document-text-outline" size={48} color={colors.primary[400]} />
    </View>
  );
};

export default PdfScanPreview;
