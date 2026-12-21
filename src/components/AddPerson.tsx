import { useState } from 'react';
import { Text, View } from 'react-native';
import { useStore } from '../store/useStore';
import { colors } from '../theme';
import { toast } from './Toast';
import { Button, Chip, ChipRow, Field, styles } from './ui';

const RELATIONS = ['Spouse', 'Child', 'Parent', 'Other'];

/** Small inline form that adds a family member and hands back the new id (same list as More → Family). */
export function AddPersonForm({ onAdded, onCancel }: { onAdded: (id: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('Child');
  const add = () => {
    const n = name.trim();
    if (!n) return;
    const id = useStore.getState().addMember({ name: n, relation: relation === 'Other' ? 'Family' : relation });
    toast(`✓ ${n} added to your family`);
    onAdded(id);
  };
  return (
    <View style={{ width: '100%', gap: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg, borderRadius: 14, padding: 12 }}>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Rayyan" autoFocus />
      <Text style={styles.label}>Relation</Text>
      <ChipRow>
        {RELATIONS.map((r) => (
          <Chip key={r} label={r} selected={relation === r} onPress={() => setRelation(r)} />
        ))}
      </ChipRow>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Button title="Cancel" variant="secondary" onPress={onCancel} /></View>
        <View style={{ flex: 1 }}><Button title="Add" icon="checkmark" disabled={!name.trim()} onPress={add} /></View>
      </View>
    </View>
  );
}

/** "＋ Add person" chip for a ChipRow of people; opens the form on its own line and picks the new person. */
export function AddPersonChip({ onAdded }: { onAdded: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return open ? (
    <AddPersonForm onCancel={() => setOpen(false)} onAdded={(id) => { setOpen(false); onAdded(id); }} />
  ) : (
    <Chip label="Add person" icon="add" onPress={() => setOpen(true)} />
  );
}
