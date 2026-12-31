//! Murmur's one public room, version 2. One row per tab, 387 bytes, big endian:
//! 6 ms since epoch, 6 random tab ID, 1 status (0 left, 1 here, 2 drawing), then
//! the cursor, the last strike and up to five lines, laid out in src/room.js.
//! No audio or account details. Expiry is a display rule only:
//! applying wall-clock expiry in the contract would make replicas disagree.
use freenet_stdlib::prelude::*;

struct Room;
const WIDTH: usize = 22 + 5 * 73;
const CAP: usize = 32;

fn merge(a: &[u8], b: &[u8]) -> Result<Vec<u8>, ContractError> {
    let mut rows = Vec::<&[u8]>::new();
    for input in [a, b] {
        if input.len() > CAP * WIDTH || input.len() % WIDTH != 0 {
            return Err(ContractError::InvalidUpdate);
        }
        for row in input.chunks_exact(WIDTH) {
            if row[12] > 2 {
                return Err(ContractError::InvalidUpdate);
            }
            rows.push(row);
        }
    }
    // Keep the greatest row for each tab. The top K distinct winners can be
    // computed before or after any grouping of merges, even at capacity.
    rows.sort_unstable_by(|a,b| b.cmp(a));
    let mut result = Vec::with_capacity(WIDTH * CAP);
    for row in rows {
        if !result.chunks_exact(WIDTH).any(|other| other[6..12] == row[6..12]) {
            result.extend_from_slice(row);
            if result.len() == WIDTH * CAP { break; }
        }
    }
    Ok(result)
}

fn digest(state: &[u8]) -> Vec<u8> {
    blake3::hash(state).as_bytes()[..12].to_vec()
}

#[contract]
impl ContractInterface for Room {
    fn validate_state(
        _: Parameters<'static>, state: State<'static>, _: RelatedContracts<'static>,
    ) -> Result<ValidateResult, ContractError> {
        Ok(if merge(&state, &[]).is_ok_and(|bytes| bytes == state.as_ref()) {
            ValidateResult::Valid
        } else {
            ValidateResult::Invalid
        })
    }

    fn update_state(
        _: Parameters<'static>, state: State<'static>, updates: Vec<UpdateData<'static>>,
    ) -> Result<UpdateModification<'static>, ContractError> {
        let mut current = state.as_ref().to_vec();
        for update in updates {
            current = match update {
                UpdateData::State(s) => merge(&current, &s)?,
                UpdateData::Delta(d) => merge(&current, &d)?,
                UpdateData::StateAndDelta { state: s, delta: d } => merge(&merge(&current, &s)?, &d)?,
                _ => return Err(ContractError::InvalidUpdate),
            };
        }
        Ok(UpdateModification::valid(State::from(current)))
    }

    fn summarize_state(
        _: Parameters<'static>, state: State<'static>,
    ) -> Result<StateSummary<'static>, ContractError> {
        Ok(StateSummary::from(digest(&state)))
    }

    fn get_state_delta(
        _: Parameters<'static>, state: State<'static>, summary: StateSummary<'static>,
    ) -> Result<StateDelta<'static>, ContractError> {
        Ok(StateDelta::from(if summary.as_ref() == digest(&state) {
            Vec::new()
        } else {
            state.as_ref().to_vec()
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn event(t: u8, id: u8) -> Vec<u8> {
        let mut row = vec![0; WIDTH];
        row[5] = t;
        row[11] = id;
        row[12] = 2;
        row
    }
    #[test]
    fn permutations_and_replays() {
        let rows: Vec<_> = (0..127).map(|i| event(i, i%47)).collect();
        let join = |a: Vec<u8>, b: &Vec<u8>| merge(&a,b).unwrap();
        let a = rows.iter().fold(vec![],join);
        let b = rows.iter().rev().fold(vec![],join);
        assert_eq!(a.len(), WIDTH*CAP);
        assert_eq!(a,b);
        assert_eq!(merge(&a,&b).unwrap(), a);
        let l = rows[..60].iter().fold(vec![],join);
        let r = rows[60..].iter().fold(vec![],join);
        assert_eq!(merge(&l, &r).unwrap(),a);
        assert_eq!(merge(&a, &event(0,0)).unwrap(),a);
    }
    #[test]
    fn bounded_and_valid() {
        for n in [1,WIDTH+1,WIDTH*(CAP+1)] {
            assert!(merge(&[], &vec![0;n]).is_err());
        }
        assert!(merge(&[], &[255;WIDTH]).is_err());
        assert_eq!(merge(&event(1,1),&event(2,1)).unwrap(),event(2,1));
    }
}
